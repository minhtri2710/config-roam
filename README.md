# Skill search

A Pi Roam plugin that keeps the skills list out of the agents' prompt. It ports the skills part of
[pi-skills](https://github.com/minhtri2710/pi-skills), a set of extensions for the Pi CLI.

## What it does

- **Hides the list.** The prompt gets one short hint in place of every skill's name and description.
- **Search.** Agents find skills by words or by name with `beowulf__config__skills__search({ queries })`. The best match
  of each query comes with its text.
- **Loads a clear match.** When at least two words of your message match a home folder skill, one of them in its name,
  that skill loads by itself. A project's skills never do, also not in your own projects: they are text of whoever wrote
  the project. Ask for one with `/skill:name`, or let the agent find it with its search.
- **`/skill:name`** anywhere in a message loads that skill, except inside a fenced code block or in a message that
  starts with another `/` command.
- **One switch per skill.** A skill switched off is left out of the list, the search and `/skill:name`.

## How to use it

It works once it is on. Its settings are under **Skill search** in Settings: "Show the skills list in the prompt", and a
switch for each skill found where agents there work. Override it in a project or session for other settings there.
Disable it at a place and agents there get Pi's own skills list back.

Pi's own **Skills** setting still decides whether home folder and project skills are used at all.

## Where skills are found

On the machine the conversation works on:

- project: `.pi/skills` in the working folder; `.agents/skills` there and in each folder above it, up to the git root
- home: `~/.config/pi/skills`, `~/.pi/agent/skills`, `~/.agents/skills`

The first skill of a name counts, so a project's comes before the home folder's in the search and for `/skill:name`; what
loads by itself is the home folder's. When agents work in the home folder itself, its skills are home ones. A skill without
a `name` has its folder's, a loose `.md` file its own. One with `disable-model-invocation: true` loads only by `/skill:name`.

## Limits

- A loaded skill stays in the prompt for the rest of the conversation, also after you switch it off.
- A skill that loads by itself is cut at 24,000 characters, and the agent is told to read the rest from the file.
- Switches go by name: two skills with one name share a switch.
- Picking a skill with `@` is Pi's own feature. This plugin's switches don't change it, and it doesn't offer skills from
  `~/.pi/agent/skills`.
- Skill files are looked up again for each request, so a very large skills folder costs time. In each skills folder at
  most 1,000 folders and 1,000 skill files are read, the deepest left out first, and no file over 256 KB.
- Only simple frontmatter is read: `name`, `description` and `disable-model-invocation` at the top level.

## What differs from pi-skills

- The `/config` screen is not ported: Pi Roam already has settings for plugins, tools and MCP servers.
- Settings belong to a place (Global, a project, a session), not to one CLI session.
- A loaded skill goes into a section of the prompt, not into a hidden message.

## Development

```sh
npm install --ignore-scripts
mkdir -p node_modules/@earendil-works
ln -sfn "$(npm root -g)/@earendil-works/pi-roam" node_modules/@earendil-works/pi-roam
npm run check
npm test
```

The page tests need Chrome or Chromium; `CHROMIUM_BIN` names one they do not find by themselves.
