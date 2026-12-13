package kalfa

import (
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"
)

// A kalfa Agent (kalfa's ADR 0005) owns one repository, its store, and has
// sessions; the registry may still list more repositories. The session host
// names the Agent a session works for, and the session's role, in two
// environment variables that kalfa reads at the session start.
const (
	EnvAgent = "KALFA_AGENT"
	EnvRole  = "KALFA_AGENT_ROLE"

	// RoleMain is the Agent's one main session, the Operator's way in to the
	// Agent, which lives from when they open the Agent until they close it
	// (internal/keeper); RoleOrchestrator is a session that holds one piece of
	// the Operator's work with several parts together, through workers of its
	// own Agent and requests to others; RoleRequest is a session kalfa starts
	// for one request thread, which works that thread only; RoleWorker is a
	// session that one of the others starts for a Task.
	RoleMain         = "main"
	RoleOrchestrator = "orchestrator"
	RoleRequest      = "request"
	RoleWorker       = "worker"
)

// roles are the roles a session may have, in the order booster shows them.
var roles = []string{RoleMain, RoleOrchestrator, RoleRequest, RoleWorker}

// RoleNames are the roles a session may have, as a text for the Operator.
func RoleNames() string { return strings.Join(roles, ", ") }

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
	if role != "" && !slices.Contains(roles, role) {
		// kalfa finds "is not a role" in it, to say that this booster is too old.
		return fmt.Errorf("%q is not a role: %s", role, RoleNames())
	}
	return nil
}

// RoleRank is a role's place in the order booster shows an Agent's sessions:
// the main session, the orchestrators, the request sessions, the workers, then
// the sessions with no role.
func RoleRank(role string) int {
	if i := slices.Index(roles, role); i >= 0 {
		return i
	}
	return len(roles)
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
