# Private desktop relay contract

Disabled by default, no change to production rent lock. Only the Editor server receives NAYLA_CONCERT_DESKTOP_ACCESS_CLIENT_ID and NAYLA_CONCERT_DESKTOP_ACCESS_CLIENT_SECRET. Do not expose these to browser, logs or GPU. Enable NAYLA_CONCERT_PRIVATE_DESKTOP_ENABLED only after protected gateway verification.

- HEAD /desktop/healthz yields 204 and X-AJN-Desktop-Gateway: ready only if the authenticated relay and short-lived connector issuance are available independently of an active desktop.
- HEAD /desktop/{leaseUuid}/healthz yields 204 and X-AJN-Lease-Id plus X-AJN-Instance-Id only after confirming an active private desktop paired to that lease and instance. Never echo untrusted request data to claim readiness. Browser routes (including WebSockets) must validate the lease and apply separate owner-only Access.
- GPU-origin port 16100 is private loopback. Scope any GPU connector credential to one lease and make it short-lived and revocable; never provision a permanent token onto rental hosts. This branch only implements Editor checks and URL publication. It does not deploy a relay, connector issuer, Access policy, or bootstrap delivery.
