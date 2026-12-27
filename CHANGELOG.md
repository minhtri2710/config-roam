# Changelog

## [Unreleased]

- Fixed: looking for the skills of a relative folder never ended. Such a folder is now refused.
- Fixed: skill folders with many links to each other took very long to look through. Each is now read once.
- Fixed: the settings page showed the skills of the folder before while it looked in a new one.
- Fixed: a long skill could be cut in the middle of a character.
- Fixed: a link in a skills folder could make each request read a whole disk. What is read there now has limits.
- Fixed: loose `.md` skills without a name were all called `skills`, so only one counted. Each has its file's name now.
- Changed: a project's skills no longer load by themselves, also not in your own projects. Use `/skill:name` or the
  search. A project's skill no longer keeps the home folder's of the same name from loading by itself, and the search
  says where each skill comes from.
- Fixed: a skill's text could close its own block in the prompt and open another.
- Fixed: `/skill:v1.2` was read as `v1`.
- Fixed: a message that quotes `<skill name="` kept a clear match from loading.

## [0.1.0]

- First version: skill search in place of the skills list, loading by match or `/skill:name`, a switch per skill.
