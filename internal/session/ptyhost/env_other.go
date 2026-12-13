//go:build !darwin

package ptyhost

// defaultLang is the locale of a program when the environment names none: the
// login session has set one, or wants none.
const defaultLang = ""
