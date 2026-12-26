#include "sleep_darwin.h"

#include <IOKit/IOMessage.h>
#include <IOKit/pwr_mgt/IOPMLib.h>
#include <dispatch/dispatch.h>

#include "_cgo_export.h"

static io_connect_t power = MACH_PORT_NULL;

static void heard(void *context, io_service_t service, natural_t type, void *argument) {
	switch (type) {
	case kIOMessageCanSystemSleep: // a machine that nobody uses asks first; no answer costs it 30 s
		IOAllowPowerChange(power, (intptr_t)argument);
		break;
	case kIOMessageSystemWillSleep:
		sleepFalls((intptr_t)argument);
		break;
	case kIOMessageSystemWillNotSleep:
	case kIOMessageSystemHasPoweredOn:
		sleepWoke();
		break;
	}
}

bool sleep_listen(void) {
	IONotificationPortRef port;
	io_object_t notifier;
	power = IORegisterForSystemPower(NULL, &port, heard, &notifier);
	if (power == MACH_PORT_NULL) {
		return false;
	}
	// The queue serves the calls with no run loop. Nothing comes before it is set.
	IONotificationPortSetDispatchQueue(port, dispatch_queue_create("io.github.stevetosak.booster.sleep", DISPATCH_QUEUE_SERIAL));
	return true;
}

void sleep_allow(intptr_t sleep) {
	IOAllowPowerChange(power, sleep);
}
