package kalfa

import (
	"errors"
	"fmt"
	"regexp"
)

// A kalfa Agent (kalfa's ADR 0005) owns repositories and has sessions; the
// session host names the Agent a session works for, and the session's role,
// in two environment variables that kalfa reads at the session start.
const (
	EnvAgent = "KALFA_AGENT"
	EnvRole  = "KALFA_AGENT_ROLE"

	// RoleMain is the Agent's one main session, which receives its requests;
	// RoleWorker is a session the main session starts for a Task.
	RoleMain   = "main"
	RoleWorker = "worker"
)

// agentName is the shape of a name in kalfa's Agent registry.
var agentName = regexp.MustCompile(`^[a-z][a-z0-9-]*$`)

// CheckAgent says why an Agent name and a role cannot name a session's Agent;
// nil when they can. The role is optional, the name is not when a role is given.
func CheckAgent(name, role string) error {
	if name == "" {
		if role != "" {
			return errors.New("a role needs an Agent")
		}
		return nil
	}
	if !agentName.MatchString(name) {
		return fmt.Errorf("%q is not an Agent name: lower-case letters, digits and dashes", name)
	}
	if role != "" && role != RoleMain && role != RoleWorker {
		return fmt.Errorf("%q is not a role: %s or %s", role, RoleMain, RoleWorker)
	}
	return nil
}

// AgentEnv is the environment that names the Agent and the role; none when
// the name is empty.
func AgentEnv(name, role string) []string {
	if name == "" {
		return nil
	}
	env := []string{EnvAgent + "=" + name}
	if role != "" {
		env = append(env, EnvRole+"="+role)
	}
	return env
}
