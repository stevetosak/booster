package kalfa

import (
	"reflect"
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

func TestRoleRank(t *testing.T) {
	got := []int{RoleRank(RoleMain), RoleRank(RoleRequest), RoleRank(RoleWorker), RoleRank("")}
	if !reflect.DeepEqual(got, []int{0, 1, 2, 3}) {
		t.Errorf("RoleRank: %v, want main, request, worker, none", got)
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
