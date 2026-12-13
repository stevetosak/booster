// The calls of macOS that the notifications need (desktop_darwin.m). A text that
// a function returns is the caller's to free; NULL is none.
#include <stdbool.h>

// app_name is the name of the app bundle that the program runs from.
char *app_name(void);

// notices_start makes this process the one that gets the app's clicks, and
// takes away what an earlier one left in the Notification Center.
void notices_start(void);
// notices_status is the UNAuthorizationStatus, or -1 when the system does not answer.
int notices_status(void);
// notices_ask has the system ask the Operator; noticesAnswered gets the answer.
void notices_ask(void);
// notices_show shows a notice in the place of the last with its id, and returns
// the error.
char *notices_show(const char *id, const char *session, const char *agent, const char *title, const char *body, bool sound);
void notices_withdraw(const char *id);

// loop_run serves the system's calls on the main thread until loop_stop.
void loop_run(void);
void loop_stop(void);
