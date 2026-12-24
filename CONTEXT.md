# booster

booster is an IDE for the agentic workflow: it hosts coding agents in full
terminals beside a classic IDE, so the developer works with agents and stays
close to the code.

## Language

**Operator**:
The person who directs the agents and owns every decision.
_Avoid_: user (in design text), owner

**Project**:
A code base the Operator works on, opened by name from booster, not by folder; it may span a main checkout and its worktrees.
_Avoid_: folder, workspace, repo (when the unit of work is meant)

**Project mark**:
Two letters on a colour that stand for a Project wherever a list names one, so that the Operator tells Projects apart without reading; no other Project has the letters, and a Project keeps its mark for good.
_Avoid_: badge, avatar, icon, tag

**Offer**:
A repository that a kalfa Agent owns and that no Project on this machine has, which booster proposes to add or to clone. The Operator takes it or puts it away; booster never takes one by itself.
_Avoid_: missing Project (no Project was lost), suggestion, import (which adds what a folder holds)

**Setup**:
The page that leads a new Operator to their first Agent session: the tools, the Projects, the Offers, an Agent for a Project, the Modules and a session, each a step with its real state. A step can be skipped, and the whole can be put away; both hold on this machine only.
_Avoid_: onboarding, wizard, first run, install (booster installs no tool)

**Folders**:
The place in booster of the sessions in a folder of no Project; a new session there asks for its folder. A session in a Project that no kalfa Agent owns stands under that Project.
_Avoid_: Elsewhere (its old name), other, home, default project

**Agent session**:
One running agent (Claude Code or pi) in its own PTY, owned by the session host and shown in the window's terminal.
_Avoid_: pane, agent (when the running instance is meant)

**kalfa Agent**:
The named owner of one repository, its store, in kalfa's Agent registry (kalfa's ADR 0005), so an Agent has one Project; an Agent session may work for one, in the role main (the Operator's way in to the Agent, which booster starts when the Operator opens the Agent and keeps until they close it), orchestrator (a session that holds one piece of work with several parts together, through workers of its Agent and requests to others), request (one session per request thread, which kalfa starts and which works that thread only) or worker. booster passes both to the session as KALFA_AGENT and KALFA_AGENT_ROLE, keeps them across a core restart and lists them as `kalfaAgent` and `kalfaRole`, since `agent` holds the agent's own session id.
_Avoid_: Agent alone (an Agent session is meant), owner

**Module**:
A part of kalfa that does one thing in the Agent sessions, such as memory or sync, and that the Operator turns on or off for the machine. booster shows what a switch would write and has kalfa write it after a yes.
_Avoid_: plugin, feature, setting (booster's own)

**Agents tree**:
The view that groups the sessions by the kalfa Agent they work for, with the Agent's main session as the group's header and a line that shows which session started which. A Project that no Agent owns is a group of its own, then come Folders. A finished session keeps its place in it for a while.
_Avoid_: rail (the Projects view), Sessions view (its old name), map (every Agent at once)

**Map**:
Every kalfa Agent with its sessions and the request threads between them, all at once over the whole window. The Agents tree unfolds into it and folds back.
_Avoid_: graph, flow, Overview (which is of the work, not of the sessions)

**Island**:
The black pill at the top of the window. At rest it names the place and the session on the screen and holds the switch between the two Rooms; it opens for what the window has to ask or to say, and becomes the pill again. The amber bead beside it counts the agents that wait.
_Avoid_: top bar (what it replaced), notch, toast, popup

**Well**:
The sheet of smoked glass in the middle of the window for what is read for long: the terminal, the code, or a page such as the Board. It is darker than the Glass round it, but for the pages in a light theme.
_Avoid_: stage, canvas, main area (its element in the code)

**Glass**:
The ground of the window, through which what lies behind it shows, blurred and in the theme's colour. On Linux booster makes it from the desktop picture and, on X11, the windows behind.
_Avoid_: blur, transparency, backdrop (the picture alone)

**Request thread**:
One request from a kalfa Agent to another, with the messages that follow it (a question back, an answer), kept by kalfa; live while it is open, taken, asked back or answered. booster shows each live one in the Agents tree, under the Agent that received it and as a line under the orchestrator that sent it, and nudges an Agent that has not taken its own.
_Avoid_: brief, ticket, message (one entry of a thread is meant)

**Finished session**:
An Agent session that ended because its work, a kalfa Task, is done, as the close that ended it said. Its row stays in the Agents tree, with one line on what came of the work, until the Operator has seen the result in the session that got it or takes the row away. One that the Operator closed is none, nor is an ended session.
_Avoid_: closed session, done (a session that closed its Task and still lives)

**Ended session**:
An Agent session whose program ended before its work did, by Ctrl+C twice or a crash for example. It keeps its place in the Agents tree and waits for the Operator, who brings it back in its conversation or closes it.
_Avoid_: dead session, crashed session (one reason of several), finished session, past session (both have left their place)

**Past session**:
An Agent session that ended and left its place, however it ended, as booster keeps it: with its kalfa Task, what came of that, and the way to its transcript. A finished session is one too, and shows as one once its row is gone from the Agents tree.
_Avoid_: history, old session, closed session

**Waiting result**:
The result of a worker, an orchestrator or a request that no Agent session took. A result normally comes as a prompt of its own to the session that started the work, else to the kalfa Agent's main session; when none lives or the prompt is refused, kalfa keeps it and gives it with the Operator's next prompt there. booster keeps one line of it, to say that it waits.
_Avoid_: notification (which only tells of it), prompt that waits (a text the agent has not got yet)

**Agent state**:
What an Agent session does now, as the agent reports it: starting, working, waiting for the Operator (it asks something) or idle (its turn ended).
_Avoid_: status (in design text), busy, blocked

**Shown state**:
What the Operator is shown of an Agent session: its Agent state, but waiting while a question in the agent's last text has no answer yet, and working while background tasks run on after its turn. What booster does with the session goes by the Agent state alone.
_Avoid_: agent state (for what is shown)

**Room**:
One of the two views that fill the window for the selected kalfa Agent, one key apart: the agents' room (its main session with the Activity feed) and the code room (the editor and the review of a checkout).
_Avoid_: mode, workspace

**Shell**:
A terminal for the Operator's own commands, one per checkout and one in the home folder, shown in the Shells view and never among the Agent sessions.
_Avoid_: terminal (the widget that draws a session), session

**Work name**:
What booster calls an Agent session by the work that it does now: the title of its Card, the name of its kalfa Task or what its request thread asks, else a name that a small model makes from the Operator's last prompts. A name that the Operator gave the session stands before it, and the program's title after it.
_Avoid_: title (the program's own), label

**Brief**:
Two sentences that booster says of an Agent session on its card: what its work is for, and where that stands. A small model writes them when a turn ends or the agent asks something, and when the Operator looks at old ones.
_Avoid_: summary, recap (Claude Code's own words on a conversation), status (the agent's state)

**Core**:
The headless booster service that owns Projects, Agent sessions, Actions, agentic config, analytics, the Cards and the Overview; every UI talks to it.
_Avoid_: backend, server, daemon

**Host**:
The program that supplies the classic IDE side and shows booster's UI through an adapter over the Core.
_Avoid_: frontend, shell, editor

**Instance**:
One booster core with its own folders and sessions: the main instance is the daily booster, the dev instance is any other build.
_Avoid_: profile, environment

**Session host**:
The part of the Core that owns the PTYs, keeps each screen for reattach and injects input; it implements `SessionBackend`.
_Avoid_: multiplexer, terminal server

**Action**:
A named, repeatable agent request offered as an IDE feature: a prompt template, optional extra instructions from the Operator and the agent that runs it.
_Avoid_: macro, command, shortcut

**Note**:
The Operator's own words in a Card, as they wrote them down in booster for an agent to do, with when that was and what the window showed. A Card can have several, and no agent changes one.
_Avoid_: todo, ticket, deferred item (kalfa's shaped work for later); Card for the words alone; kalfa's Note, which is the whole Card where kalfa keeps it

**Card**:
An idea of the Operator on its way from their words to finished work, the unit of the Board: beside its Notes it has what an agent adds (a title, a goal, a Done when, a Topic, the kalfa Task and the pull request it became) and the column it stands in. Inbox, Ready (the Operator's yes to start it, on which the Core gives it to the Main session of its Project's Agent) and Done are set; In work and For you (a question or a result waits for the Operator) follow from its Task and that Task's session. A closed card goes from Done to the archive, and only the Operator deletes one. Several cards of one Project can be merged into one, and a whole Topic can be one card, whose work is one Plan with the Topic's cards as its steps; until that work begins, both can be undone. A Card that became a part of another one has no place of its own on the Board; whoever looks for it finds the one that holds it.
_Avoid_: issue, ticket, story, item, Task (kalfa's work that a card may become)

**Shared Project, Local Project**:
Whether kalfa takes a Project's memory to the Operator's other machines or keeps it on this one. The Cards of the Project go the same way, so no word of a Local Project stands in the file of a Shared one's Card, and a Card moves from a Local to a Shared one only after the Operator has read what goes.
_Avoid_: public, private (which say who may read a repository), synced

**Topic**:
A group of Cards about one thing, with a name, across Projects: all of them Shared ones, or all Local.
_Avoid_: label, tag, epic, category

**Sort**:
The Core's own run of an agent over the Cards that are new in Inbox: it gives them a Topic, a title, a goal and a Done when, and marks duplicates and what is already built for the Operator to confirm. It starts no work.
_Avoid_: triage, grooming, cleanup

**Board**:
The place of the Cards, in columns from Inbox to Done, and the first that the window shows: here the Operator writes, sorts, approves and follows their Notes.
_Avoid_: Overview (it had this name before), Notes (the place before it), kanban

**Overview**:
The big picture of the work across every Project, as kalfa holds it: what was done (closed Tasks and finished Plans), what is under way (open Tasks and Plans) and what comes next (next steps, Plans not begun, deferred items). Who works and who waits is in the Agents tree.
_Avoid_: Board (its old name), dashboard

**Supervised work**:
Work whose code the Operator writes themselves, with an Agent session that helps, because they do not know its topic yet; a topic that they know goes to the autonomous way, where an agent does the work alone.
_Avoid_: pair programming, learning mode, tutorial

**Part**:
One piece of a supervised work, agreed in the session before any code: an intent, a place in the code and who writes it, the Operator or the agent.
_Avoid_: step (of a Plan), stub, Section (of a kalfa Task)

**Intent**:
One sentence in plain words on what a piece of code is for, said before the code is written.
_Avoid_: comment, summary (which describe code that is there)

**Helper**:
The face that the agent of a supervised work has in the editor, made of booster's icon: it sits at the Operator's line, shows what goes on, and its answers come out of it as a popup, only after the Operator asked or said that a part is finished.
_Avoid_: assistant, bot, avatar (in design text), agent (the session behind it)
