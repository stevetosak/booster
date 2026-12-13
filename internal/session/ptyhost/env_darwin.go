package ptyhost

// defaultLang is the locale of a program when the environment names none. An
// app that Finder starts gets none, and a shell then takes a letter outside
// ASCII as several characters; the terminal app of macOS sets one too.
const defaultLang = "en_US.UTF-8"
