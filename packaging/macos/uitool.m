// uitool uses a Mac as a person does, for check-app.sh: it sends keys, and it
// finds and uses what the accessibility tree of an app shows, also what its web
// page or the Notification Center shows. The program that starts it needs the
// permission for Accessibility.
//
//	uitool key CHORD...            sends keys such as Cmd+Shift+P
//	uitool type TEXT               types a text
//	uitool find APP TEXT           prints the first element with the text, or fails
//	uitool do APP TEXT ACTION      does an action of the first element that has both
//	uitool dump APP                prints every element that has a text
//
// APP is a bundle identifier. An action is AXPress, or one that an app names
// itself ("Name:Allow").
#import <ApplicationServices/ApplicationServices.h>
#import <Cocoa/Cocoa.h>

static void fail(NSString *why) {
	fprintf(stderr, "uitool: %s\n", why.UTF8String);
	exit(1);
}

// The places of the keys on every keyboard (kVK_*).
static NSDictionary<NSString *, NSNumber *> *keyCodes(void) {
	return @{
		@"A" : @0, @"S" : @1, @"D" : @2, @"F" : @3, @"H" : @4, @"G" : @5, @"Z" : @6, @"X" : @7, @"C" : @8, @"V" : @9, @"B" : @11, @"Q" : @12, @"W" : @13,
		@"E" : @14, @"R" : @15, @"Y" : @16, @"T" : @17, @"1" : @18, @"2" : @19, @"3" : @20, @"4" : @21, @"6" : @22, @"5" : @23, @"9" : @25, @"7" : @26,
		@"8" : @28, @"0" : @29, @"O" : @31, @"U" : @32, @"I" : @34, @"P" : @35, @"Enter" : @36, @"L" : @37, @"J" : @38, @"K" : @40, @"," : @43,
		@"N" : @45, @"M" : @46, @"Tab" : @48, @"Space" : @49, @"`" : @50, @"Escape" : @53, @"F4" : @118, @"F7" : @98, @"Left" : @123, @"Right" : @124,
		@"Down" : @125, @"Up" : @126,
	};
}

static void post(CGEventRef event, CGEventFlags flags) {
	CGEventSetFlags(event, flags);
	CGEventPost(kCGHIDEventTap, event);
	CFRelease(event);
	usleep(20000);
}

static void sendKey(NSString *chord) {
	NSMutableArray<NSString *> *parts = [[chord componentsSeparatedByString:@"+"] mutableCopy];
	NSNumber *code = keyCodes()[parts.lastObject];
	if (code == nil) fail([@"no such key: " stringByAppendingString:chord]);
	[parts removeLastObject];
	NSDictionary<NSString *, NSNumber *> *modifiers = @{@"Cmd" : @(kCGEventFlagMaskCommand), @"Shift" : @(kCGEventFlagMaskShift), @"Option" : @(kCGEventFlagMaskAlternate), @"Ctrl" : @(kCGEventFlagMaskControl)};
	CGEventFlags flags = 0;
	for (NSString *part in parts) {
		if (modifiers[part] == nil) fail([@"no such modifier: " stringByAppendingString:chord]);
		flags |= modifiers[part].unsignedLongLongValue;
	}
	for (int down = 1; down >= 0; down--) post(CGEventCreateKeyboardEvent(NULL, code.unsignedShortValue, down), flags);
	usleep(150000);
}

static void typeText(NSString *text) {
	for (NSUInteger i = 0; i < text.length; i++) {
		UniChar c = [text characterAtIndex:i];
		for (int down = 1; down >= 0; down--) {
			CGEventRef event = CGEventCreateKeyboardEvent(NULL, 0, down);
			CGEventKeyboardSetUnicodeString(event, 1, &c);
			post(event, 0);
		}
	}
}

static NSString *attribute(AXUIElementRef e, CFStringRef name) {
	CFTypeRef value = NULL;
	if (AXUIElementCopyAttributeValue(e, name, &value) != kAXErrorSuccess || value == NULL) return @"";
	id v = CFBridgingRelease(value);
	return [v isKindOfClass:NSString.class] ? v : @"";
}

static NSString *textOf(AXUIElementRef e) {
	NSMutableArray *texts = [NSMutableArray array];
	for (id name in @[ (__bridge id)kAXTitleAttribute, (__bridge id)kAXDescriptionAttribute, (__bridge id)kAXValueAttribute, (__bridge id)kAXHelpAttribute ]) {
		NSString *t = attribute(e, (__bridge CFStringRef)name);
		if (t.length > 0) [texts addObject:t];
	}
	return [[texts componentsJoinedByString:@" | "] stringByReplacingOccurrencesOfString:@"\n" withString:@"\\n"];
}

static NSArray<NSString *> *actionsOf(AXUIElementRef e) {
	CFArrayRef names = NULL;
	return AXUIElementCopyActionNames(e, &names) == kAXErrorSuccess && names != NULL ? CFBridgingRelease(names) : @[];
}

// walk calls visit for e and what is in it until visit says stop.
static BOOL walk(AXUIElementRef e, BOOL (^visit)(AXUIElementRef)) {
	if (visit(e)) return YES;
	CFTypeRef value = NULL;
	if (AXUIElementCopyAttributeValue(e, kAXChildrenAttribute, &value) != kAXErrorSuccess || value == NULL) return NO;
	for (id child in (NSArray *)CFBridgingRelease(value))
		if (walk((__bridge AXUIElementRef)child, visit)) return YES;
	return NO;
}

static BOOL walkApp(NSString *bundle, BOOL (^visit)(AXUIElementRef)) {
	for (NSRunningApplication *app in [NSRunningApplication runningApplicationsWithBundleIdentifier:bundle]) {
		AXUIElementRef e = AXUIElementCreateApplication(app.processIdentifier);
		BOOL found = walk(e, visit);
		CFRelease(e);
		if (found) return YES;
	}
	return NO;
}

static void print(AXUIElementRef e) {
	NSString *actions = [[actionsOf(e) componentsJoinedByString:@"; "] stringByReplacingOccurrencesOfString:@"\n" withString:@" "];
	printf("%s \"%s\" [%s]\n", attribute(e, kAXRoleAttribute).UTF8String, textOf(e).UTF8String, actions.UTF8String);
}

int main(int argc, char **argv) {
	@autoreleasepool {
		NSMutableArray<NSString *> *args = [NSMutableArray array];
		for (int i = 1; i < argc; i++) [args addObject:@(argv[i])];
		NSString *verb = args.firstObject ?: @"";
		if (args.count > 0) [args removeObjectAtIndex:0];
		if (!AXIsProcessTrusted()) fail(@"no permission for Accessibility");
		if ([verb isEqual:@"key"]) {
			for (NSString *chord in args) sendKey(chord);
		} else if ([verb isEqual:@"type"] && args.count == 1) {
			typeText(args[0]);
		} else if ([verb isEqual:@"find"] && args.count == 2) {
			if (!walkApp(args[0], ^BOOL(AXUIElementRef e) {
				    if (![textOf(e) containsString:args[1]]) return NO;
				    print(e);
				    return YES;
			    })) fail([@"nothing shows " stringByAppendingString:args[1]]);
		} else if ([verb isEqual:@"do"] && args.count == 3) {
			if (!walkApp(args[0], ^BOOL(AXUIElementRef e) {
				    if (![textOf(e) containsString:args[1]]) return NO;
				    for (NSString *action in actionsOf(e))
					    if ([action containsString:args[2]] && AXUIElementPerformAction(e, (__bridge CFStringRef)action) == kAXErrorSuccess) {
						    print(e);
						    return YES;
					    }
				    return NO;
			    })) fail([NSString stringWithFormat:@"nothing with the text %@ has the action %@", args[1], args[2]]);
		} else if ([verb isEqual:@"dump"] && args.count == 1) {
			walkApp(args[0], ^BOOL(AXUIElementRef e) {
				if (textOf(e).length > 0) print(e);
				return NO;
			});
		} else {
			fail(@"unknown command");
		}
	}
	return 0;
}
