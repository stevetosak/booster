// The calls of macOS that a sleep needs (sleep_darwin.c).
#include <stdbool.h>
#include <stdint.h>

// sleep_listen has the system tell of each sleep from now on, and wait for the answer to
// it. sleepFalls and sleepWoke get what it says. false where the system refuses.
bool sleep_listen(void);
// sleep_allow is the answer to the sleep that sleepFalls got.
void sleep_allow(intptr_t sleep);
