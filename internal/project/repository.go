package project

import (
	"net/url"
	"regexp"
	"strings"
)

// Repository is a repository of a git host, as a plain kalfa project key names
// it: host/owner/name.
type Repository struct{ Host, Owner, Name string }

// localHost stands in a key for a repository with no remote, which no other
// machine can get.
const localHost = "local"

var (
	// A name that starts with a dash would be an option to git or ssh, and one
	// that starts with a dot a hidden folder, .git among them.
	plainName = regexp.MustCompile(`^[a-z0-9_][a-z0-9._-]{0,99}$`)
	plainHost = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$`)
)

// maxHost is how long the name of a host may be.
const maxHost = 253

// ParseKey reads a plain key. It refuses every other one, also one that kalfa
// makes (local/<folder>, a group in a group): a key can come from a file that
// other machines write, and its parts become an address and a folder's name.
func ParseKey(key string) (Repository, bool) {
	parts := strings.Split(key, "/")
	if len(parts) != 3 {
		return Repository{}, false
	}
	r := Repository{Host: parts[0], Owner: parts[1], Name: parts[2]}
	ok := r.Host != localHost && len(r.Host) <= maxHost && plainHost.MatchString(r.Host) && plainName.MatchString(r.Owner) && plainName.MatchString(r.Name)
	return r, ok
}

// Reach is how git gets to a host.
type Reach string

const (
	ReachSSH   Reach = "ssh"
	ReachHTTPS Reach = "https"
)

// Remote is how one repository of a host is reached, without its path, so that
// another one of the host can be reached in the same way. It has no password or
// token of the address that it was read from.
type Remote struct {
	Reach Reach
	User  string // of ReachSSH
	Port  string // "" for the usual one
	scp   bool   // user@host:path, and not ssh://user@host/path
}

// DefaultRemote is how a host is reached of which nothing more is known.
func DefaultRemote(reach Reach) Remote {
	return Remote{Reach: reach, User: "git", scp: true}
}

var (
	remoteUser = regexp.MustCompile(`^[A-Za-z0-9_][A-Za-z0-9._-]*$`)
	remotePort = regexp.MustCompile(`^[0-9]{1,5}$`)
)

// ParseRemote reads how the address of a remote reaches its host; ok is false
// for one that is neither SSH nor HTTPS, or that names no key.
func ParseRemote(address string) (_ Remote, ok bool) {
	if KeyFromRemote(address) == "" {
		return Remote{}, false
	}
	r := DefaultRemote(ReachSSH)
	if !urlScheme.MatchString(address) {
		if user, _, has := strings.Cut(address, "@"); has && remoteUser.MatchString(user) {
			r.User = user
		}
		return r, true
	}
	u, err := url.Parse(address)
	if err != nil {
		return Remote{}, false
	}
	switch strings.ToLower(u.Scheme) {
	case "ssh":
		r.scp = false
		if user := u.User.Username(); remoteUser.MatchString(user) {
			r.User = user
		}
	case "https":
		r = Remote{Reach: ReachHTTPS}
	default:
		return Remote{}, false
	}
	if port := u.Port(); remotePort.MatchString(port) {
		r.Port = port
	}
	return r, true
}

// Address is where git gets a repository, reached as m says. A key has only
// small letters, and the hosts find a repository in any case.
func (r Repository) Address(m Remote) string {
	path := r.Owner + "/" + r.Name + ".git"
	host := r.Host
	if m.Port != "" {
		host += ":" + m.Port
	}
	switch {
	case m.Reach == ReachHTTPS:
		return "https://" + host + "/" + path
	case m.scp:
		return m.User + "@" + r.Host + ":" + path
	}
	return "ssh://" + m.User + "@" + host + "/" + path
}

// RemoteOf reads how the origin of the checkout at dir is reached.
func RemoteOf(dir string) (_ Remote, ok bool) {
	address, err := originOf(dir)
	if err != nil {
		return Remote{}, false
	}
	return ParseRemote(address)
}
