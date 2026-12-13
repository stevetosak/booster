package kalfa

import (
	"reflect"
	"strings"
	"testing"
)

func TestCheckAgent(t *testing.T) {
	for _, c := range []struct {
		name, role string
		ok         bool
	}{
		{"", "", true},
		{"infra", "", true},
		{"work-2", RoleWorker, true},
		{"kalfa", RoleMain, true},
		{"infra", RoleRequest, true},
		{"infra", RoleOrchestrator, true},
		{"", RoleMain, false},
		{"Infra", "", false},
		{"2nd", "", false},
		{"infra", "boss", false},
	} {
		if err := CheckAgent(c.name, c.role); (err == nil) != c.ok {
			t.Errorf("CheckAgent(%q, %q) = %v, want ok %v", c.name, c.role, err, c.ok)
		}
	}
}

// TestAnUnknownRoleIsRefusedInTheWordsThatKalfaReads: kalfa finds "is not a
// role" in the error and then says that this booster is too old for the role.
func TestAnUnknownRoleIsRefusedInTheWordsThatKalfaReads(t *testing.T) {
	err := CheckAgent("infra", "boss")
	if want := `"boss" is not a role: main, orchestrator, request, worker`; err == nil || err.Error() != want {
		t.Errorf("%v, want %s", err, want)
	}
}

func TestRoleRank(t *testing.T) {
	got := []int{RoleRank(RoleMain), RoleRank(RoleOrchestrator), RoleRank(RoleRequest), RoleRank(RoleWorker), RoleRank("")}
	if !reflect.DeepEqual(got, []int{0, 1, 2, 3, 4}) {
		t.Errorf("RoleRank: %v, want main, orchestrator, request, worker, none", got)
	}
	for _, role := range []string{RoleMain, RoleOrchestrator, RoleRequest, RoleWorker} {
		if !strings.Contains(RoleNames(), role) {
			t.Errorf("RoleNames %q leaves out %s", RoleNames(), role)
		}
	}
}

func TestAgentEnv(t *testing.T) {
	if env := AgentEnv("", ""); env != nil {
		t.Errorf("no Agent: %v", env)
	}
	if env := AgentEnv("infra", ""); !reflect.DeepEqual(env, []string{"KALFA_AGENT=infra"}) {
		t.Errorf("no role: %v", env)
	}
	if env := AgentEnv("infra", RoleMain); !reflect.DeepEqual(env, []string{"KALFA_AGENT=infra", "KALFA_AGENT_ROLE=main"}) {
		t.Errorf("with a role: %v", env)
	}
}
