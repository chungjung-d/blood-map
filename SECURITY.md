# Security

Please report a problem privately, through
[Report a vulnerability](https://github.com/chungjung-d/blood-map/security/advisories/new), and not in an issue.
Say what someone could do with it, and add the style, tile, font or picture that shows it if there is one.

Only the newest version gets fixes.

blood-map reads files that others made: styles, tiles, fonts, pictures and video. One that crashes it, keeps it
busy without end or makes it use memory without limit is a problem worth reporting. So is a program of this
repository that reads or loads something its style should not lead to.

Blood is pre-alpha, and its own cryptography and TLS are not audited. The programs here load maps with AWS-LC
instead. Do not rely on either to protect anything that matters.
