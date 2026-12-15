# Version Compatibility

The desktop client, bundled web UI, and server are compatible when their
versions have the same numeric major and minor components and all report
protocol version 1. For example, 0.2.0 and 0.2.1 are compatible; 0.3.0 and
1.2.0 are not compatible with 0.2.x. Patch differences are informational in
Settings > About, which displays each component's exact release identity.

Versions must be valid X.Y.Z SemVer strings (optional valid prerelease/build
suffixes are accepted). Missing, malformed, or unknown legacy versions and
missing or mismatched protocols are rejected, not treated as compatible.
Incompatible components block sending and other mutations. Install a client
and server from the same major.minor line with the same supported protocol.

Patch releases must preserve API compatibility. Breaking API changes require
a minor version bump (or a major version bump); protocol changes must also be
reflected in the explicit protocol version. Release metadata consistency tests
still require exact versions across components packaged from one release.
