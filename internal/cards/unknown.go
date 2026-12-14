package cards

import "reflect"

// Two machines can run two versions of booster, so a file may have fields that
// this one does not know. They stay when it writes the file.

// keepUnknown gives the document now, with what the file has beside the document
// that was read from it. The way in which another machine names a Project stays
// for as long as it is the same Project.
func keepUnknown(file, was, now map[string]any) map[string]any {
	out := map[string]any{}
	sameProject := reflect.DeepEqual(was["key"], now["key"]) && reflect.DeepEqual(was["project"], now["project"])
	for name, v := range file {
		if _, known := was[name]; !known && (sameProject || !namesProject(name)) {
			out[name] = v
		}
	}
	for name, v := range now {
		out[name] = keepIn(file[name], was[name], v)
	}
	return out
}

func namesProject(field string) bool { return field == "key" || field == "project" }

// withRead gives the document that this booster would write of what it read, with
// all that it read. What is in the one and not in the other is known, and left out
// on purpose.
func withRead(would, read any) any {
	switch would := would.(type) {
	case map[string]any:
		read, ok := read.(map[string]any)
		if !ok {
			return would
		}
		out := map[string]any{}
		for name, v := range read {
			if !namesProject(name) {
				out[name] = v
			}
		}
		for name, v := range would {
			out[name] = withRead(v, read[name])
		}
		return out
	case []any:
		read, ok := read.([]any)
		if !ok || len(read) != len(would) {
			return would
		}
		out := make([]any, len(would))
		for i, v := range would {
			out[i] = withRead(v, read[i])
		}
		return out
	}
	return would
}

// keepIn is keepUnknown for one value.
func keepIn(file, was, now any) any {
	if file == nil || was == nil {
		return now
	}
	if reflect.DeepEqual(was, now) {
		return file
	}
	switch now := now.(type) {
	case map[string]any:
		f, fok := file.(map[string]any)
		w, wok := was.(map[string]any)
		if fok && wok {
			return keepUnknown(f, w, now)
		}
	case []any:
		f, fok := file.([]any)
		w, wok := was.([]any)
		if fok && wok && len(f) == len(w) {
			return keepInList(f, w, now)
		}
	}
	return now
}

// keepInList finds for each element of now the one that it was: the same one, or
// the one with its id or the time at which it was written.
func keepInList(file, was, now []any) []any {
	out := make([]any, len(now))
	for i, v := range now {
		out[i] = v
		for k, w := range was {
			if reflect.DeepEqual(v, w) || sameElement(v, w) {
				out[i] = keepIn(file[k], w, v)
				break
			}
		}
	}
	return out
}

func sameElement(a, b any) bool {
	x, xok := a.(map[string]any)
	y, yok := b.(map[string]any)
	if !xok || !yok {
		return false
	}
	for _, name := range []string{"id", "written"} {
		if x[name] != nil && x[name] == y[name] {
			return true
		}
	}
	return false
}
