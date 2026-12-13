#import <CoreServices/CoreServices.h>
#import <Foundation/Foundation.h>
#import <UserNotifications/UserNotifications.h>

#import "_cgo_export.h"
#import "desktop_darwin.h"

// How long a call waits for the system's answer.
static const int64_t answerLimit = 5 * NSEC_PER_SEC;

static NSString *text(const char *s) { return [NSString stringWithUTF8String:s] ?: @""; }

static NSString *told(NSError *e) { return [NSString stringWithFormat:@"%@ %ld: %@", e.domain, (long)e.code, e.localizedDescription]; }

static UNUserNotificationCenter *center(void) { return [UNUserNotificationCenter currentNotificationCenter]; }

@interface BoosterNotices : NSObject <UNUserNotificationCenterDelegate>
@end

@implementation BoosterNotices

// Without it macOS shows no banner while booster is the active app; the core
// sends a notice only for what the Operator does not look at.
- (void)userNotificationCenter:(UNUserNotificationCenter *)c
       willPresentNotification:(UNNotification *)notice
         withCompletionHandler:(void (^)(UNNotificationPresentationOptions))then {
	then(UNNotificationPresentationOptionBanner | UNNotificationPresentationOptionList | UNNotificationPresentationOptionSound);
}

- (void)userNotificationCenter:(UNUserNotificationCenter *)c
    didReceiveNotificationResponse:(UNNotificationResponse *)response
             withCompletionHandler:(void (^)(void))then {
	if ([response.actionIdentifier isEqual:UNNotificationDefaultActionIdentifier]) {
		NSDictionary *about = response.notification.request.content.userInfo;
		noticeClicked((char *)[about[@"session"] ?: @"" UTF8String], (char *)[about[@"agent"] ?: @"" UTF8String]);
	}
	then();
}

@end

static BoosterNotices *delegate; // the center does not keep it

char *app_name(void) {
	NSBundle *app = NSBundle.mainBundle;
	if (app.bundleIdentifier == nil) return NULL;
	NSString *name = [app objectForInfoDictionaryKey:@"CFBundleName"];
	return name == nil ? NULL : strdup(name.UTF8String);
}

void notices_start(void) {
	@autoreleasepool {
		// macOS refuses the notifications of an app that it does not know yet,
		// and a core that was started by hand may come before the first start
		// from Finder.
		LSRegisterURL((__bridge CFURLRef)NSBundle.mainBundle.bundleURL, false);
		delegate = [BoosterNotices new];
		center().delegate = delegate;
		[center() removeAllDeliveredNotifications];
	}
}

int notices_status(void) {
	@autoreleasepool {
		__block int status = -1;
		dispatch_semaphore_t answered = dispatch_semaphore_create(0);
		[center() getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *settings) {
			status = (int)settings.authorizationStatus;
			dispatch_semaphore_signal(answered);
		}];
		dispatch_semaphore_wait(answered, dispatch_time(DISPATCH_TIME_NOW, answerLimit));
		return status;
	}
}

void notices_ask(void) {
	@autoreleasepool {
		[center() requestAuthorizationWithOptions:UNAuthorizationOptionAlert | UNAuthorizationOptionSound
		                        completionHandler:^(BOOL granted, NSError *e) {
			                        noticesAnswered(granted, e == nil ? NULL : (char *)told(e).UTF8String);
		                        }];
	}
}

char *notices_show(const char *id, const char *session, const char *agent, const char *title, const char *body, bool sound) {
	@autoreleasepool {
		UNMutableNotificationContent *content = [UNMutableNotificationContent new];
		content.title = text(title);
		content.body = text(body);
		content.userInfo = @{@"session" : text(session), @"agent" : text(agent)};
		if (sound) content.sound = UNNotificationSound.defaultSound;
		__block char *fault = NULL;
		dispatch_semaphore_t added = dispatch_semaphore_create(0);
		[center() addNotificationRequest:[UNNotificationRequest requestWithIdentifier:text(id) content:content trigger:nil]
		           withCompletionHandler:^(NSError *e) {
			           if (e != nil) fault = strdup(told(e).UTF8String);
			           dispatch_semaphore_signal(added);
		           }];
		if (dispatch_semaphore_wait(added, dispatch_time(DISPATCH_TIME_NOW, answerLimit)) != 0) return strdup("macOS does not answer");
		return fault;
	}
}

void notices_withdraw(const char *id) {
	@autoreleasepool {
		[center() removeDeliveredNotificationsWithIdentifiers:@[ text(id) ]];
	}
}

void loop_run(void) {
	// A loop that waits for nothing ends at once, so it waits for a timer that
	// never fires.
	CFRunLoopTimerRef never = CFRunLoopTimerCreateWithHandler(NULL, 1e12, 0, 0, 0, ^(CFRunLoopTimerRef t){});
	CFRunLoopAddTimer(CFRunLoopGetMain(), never, kCFRunLoopDefaultMode);
	CFRunLoopRun();
	CFRelease(never);
}

void loop_stop(void) {
	// As a block of the loop, it also ends one that did not start yet.
	CFRunLoopPerformBlock(CFRunLoopGetMain(), kCFRunLoopDefaultMode, ^{ CFRunLoopStop(CFRunLoopGetMain()); });
	CFRunLoopWakeUp(CFRunLoopGetMain());
}
