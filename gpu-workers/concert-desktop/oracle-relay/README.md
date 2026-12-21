# Oracle private desktop relay

Prototype, OFF by default. Point only an Access-verified, owner-only Cloudflare
Tunnel ingress at localhost:16102; enable cloudflared access JWT validation with
the app's pinned audience, including WebSockets. Do not expose either loopback
port or enable this service if another untrusted user/process can reach it.
Use an isolated dedicated service account/host. Separate the owner policy from the
Editor service token policy, and limit service token permissions at the edge.

The trusted issuer must own /run/ajn-oracle-relay/lease.json and update it by
atomic rename. Record exactly id, instanceId and expiresAt from the durable
ledger and only pair after verifying which instance controls the forwarded
port. Run just one lease; reject new registrations until the old SSH transport
is killed and its port no longer listening. Never accept a caller-chosen
upstream address or trust an arbitrary HTTP response as the lease identity.

Use a dedicated OpenSSH account with public key only, no session channels
(MaxSessions 0), GatewayPorts no, AllowTcpForwarding remote, no TTY/x11/agent,
and per-key restrict,port-forwarding,permitlisten="127.0.0.1:16101",
expiry-time="..." options. Use a new instance-generated key per lease; verify
its public key via trusted instance provisioning before installing the scoped
authorized key. GPU uses ssh -N, ExitOnForwardFailure=yes, BatchMode=yes,
StrictHostKeyChecking=yes with pinned Oracle host key and remote forwarding
127.0.0.1:16101 to GPU localhost:16100. Never deliver a permanent tunnel
credential. At stop/expiry the trusted controller must remove its registration,
kill that specific SSH connection and remove its authorized key. OpenSSH key
expiry does not kill an established session by itself. Verify termination.

Start only after issuer and Access isolation gates are real; default
AJN_TRUSTED_ISSUER_READY unset. HTTP and WebSockets must use the lease path.
Test the actual Selkies assets and socket URL handling, same-origin only; if
Selkies produces root-relative URLs, configure upstream base-path support
rather than routing unrelated root paths. Local test uses a mock desktop, not
a Selkies or GPU session. No automated issuer or cloud rollout is included.

## Manual offline staging / fulfillment

Test from this directory: `node test-auth.mjs && node test.mjs`. Tests create
only ephemeral loopback listeners and disposable keys. No production secrets.

Do not set up these incomplete prerequisites on production as-is. Operator
installation on the isolated host requires Node 20+, a dedicated unprivileged
relay service account, a different unprivileged SSH forwarding account,
root-owned /run/ajn-oracle-relay (0755, no group/world writes), and supervised
Cloudflare ingress enforcing Access JWT app audience. Keep a separate SSH
daemon or Match block limited to the dedicated account, and validate with
`sshd -t` before a reload. Use the documented account restrictions, exact
`AuthorizedKeysFile /run/ajn-oracle-relay/authorized_keys`, PubkeyAuthentication
yes and PasswordAuthentication/KbdInteractiveAuthentication off for that
account. Firewall SSH to the particular approved GPU path. Only the trusted
operator may execute the privileged helper, never from a remote HTTP endpoint.
The state and public key are readable locally but writable only by root.

1. Trusted operator validates durable lease/instance plus freshly generated
   GPU public key out of band. From the installation directory:
   `sudo node authorize.mjs authorize < /secure/path/lease.json`.
   Input JSON fields: id, numeric instanceId, expiresAt, publicKey (key type
   and base64 only). This does not publish the lease.
2. From that instance use the scoped forwarding SSH connection with pinned
   host keys. Verify that loopback 16101 corresponds to this specific SSH
   child and that the desktop responds before declaring active:
   `sudo node authorize.mjs activate-after-verify LEASE_UUID`.
3. Only after end-to-end Access and issuer validation, run start.mjs under
   the unprivileged relay account with AJN_TRUSTED_ISSUER_READY=true.
4. At stop or expiry run `sudo node authorize.mjs revoke LEASE_UUID`. This
   removes the link and key, and fences further starts. The relay closes
   open sessions on its short revocation interval. Terminate the matching
   supervised OpenSSH transport, verify that loopback 16101 no longer
   listens, then run
   `sudo node authorize.mjs clear-after-disconnect LEASE_UUID`. The helper
   does not kill SSH itself and does not verify instance destruction; the
   trusted issuer/watchdog must perform these steps independently and in
   order. Never clear the fence to work around an unidentified listener.
