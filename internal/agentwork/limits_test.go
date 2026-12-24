package agentwork

import (
	"reflect"
	"testing"
	"time"
)

func TestNearlyUsed(t *testing.T) {
	w := func(percent float64) *Window { return &Window{Percent: percent} }
	for _, c := range []struct {
		name string
		l    *Limits
		want bool
	}{
		{"no limit known", nil, false},
		{"room in both", &Limits{FiveHour: w(94), SevenDay: w(50)}, false},
		{"the five hours", &Limits{FiveHour: w(95)}, true},
		{"the week", &Limits{FiveHour: w(1), SevenDay: w(100)}, true},
	} {
		if got := c.l.NearlyUsed(); got != c.want {
			t.Errorf("%s: %v", c.name, got)
		}
	}
}

func TestTheNewestLimitsWin(t *testing.T) {
	early, late := noon.Add(time.Hour), noon.Add(6*time.Hour)
	w := func(percent float64, resets time.Time) *Window { return &Window{Percent: percent, ResetsAt: resets} }
	for _, c := range []struct {
		name       string
		a, b, want *Window
	}{
		{"the first report", nil, w(3, early), w(3, early)},
		{"a report with no window", w(3, early), nil, w(3, early)},
		{"more use", w(3, early), w(5, early), w(5, early)},
		{"an idle session's old number", w(5, early), w(3, early), w(5, early)},
		{"the next window", w(90, early), w(1, late), w(1, late)},
		{"an idle session's old window", w(1, late), w(90, early), w(1, late)},
	} {
		if got := (Limits{FiveHour: c.a}).Join(Limits{FiveHour: c.b}); !reflect.DeepEqual(got, Limits{FiveHour: c.want}) {
			t.Errorf("%s: %+v, want %+v", c.name, got.FiveHour, c.want)
		}
		if got := (Limits{SevenDay: c.a}).Join(Limits{SevenDay: c.b}); !reflect.DeepEqual(got, Limits{SevenDay: c.want}) {
			t.Errorf("%s, seven days: %+v, want %+v", c.name, got.SevenDay, c.want)
		}
	}
}

func TestOldLimitsChangeNothing(t *testing.T) {
	l := Limits{FiveHour: &Window{Percent: 5, ResetsAt: noon}, SevenDay: &Window{Percent: 5, ResetsAt: noon}}
	for _, percent := range []float64{3, 5} {
		if got := l.Join(Limits{FiveHour: &Window{Percent: percent, ResetsAt: noon}}); got != l {
			t.Errorf("%v%% again made other limits", percent)
		}
	}
}

func TestAWindowPastItsResetIsGone(t *testing.T) {
	l := Limits{FiveHour: &Window{Percent: 90, ResetsAt: noon}, SevenDay: &Window{Percent: 5, ResetsAt: noon.Add(time.Hour)}}
	if got := l.At(noon.Add(-time.Second)); got == nil || *got != l {
		t.Errorf("before the reset: %+v", got)
	}
	if got := l.At(noon); got == nil || got.FiveHour != nil || got.SevenDay != l.SevenDay {
		t.Errorf("at the reset: %+v", got)
	}
	if got := l.At(noon.Add(time.Hour)); got != nil {
		t.Errorf("after both: %+v", got)
	}
}
