# Security

Please report a problem privately, through
[Report a vulnerability](https://github.com/chungjung-d/blood-map/security/advisories/new), and not in an issue.
Say what someone could do with it, and add the style, tile, font, picture or command that shows it.

It is fine to have found it with AI. Please see it happen yourself first: a report without a way to see it is closed. You
are named in the notes of the release that fixes it, unless you would rather not be. Please do not write about it elsewhere
before that.

Only the newest version gets fixes.

blood-map reads files that others made: styles, tiles, fonts, pictures and video. One that crashes it, keeps it
busy without end or makes it use memory without limit is a problem worth reporting. So is a program of this
repository that reads or loads something its style should not lead to.

Blood is pre-alpha, and its own cryptography and TLS are not audited. The programs here load maps with AWS-LC
instead. Do not rely on either to protect anything that matters.
