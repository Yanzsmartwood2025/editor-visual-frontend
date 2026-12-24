"""Nayla Selkies: build an API rent request from a verified live quote.
No network or rental in this module. The API broker must register the exact lease
deadline and destroy contract after expiry even if boot fails.
"""
import re
from decimal import Decimal, InvalidOperation
from dataclasses import dataclass
PINNED_IMAGE = "docker.io/vastai/kvm:ubuntu_desktop_22.04-2025-11-21"
BOOT_URL = "https://raw.githubusercontent.com/Yanzsmartwood2025/editor-visual-frontend/532e8d31728071ce024daeca83d1337b886d0e97/ops/nayla-selkies-2.3.1-vast-template.sh"
BOOT_SHA = "82e4775c8b76a044d0c06e59a750a06a87c7c4f6b623865cb0807f4ef278444d"

def price(x):
    try: d=Decimal(str(x))
    except (InvalidOperation,ValueError,TypeError): raise ValueError("invalid price") from None
    if not d.is_finite() or d < 0: raise ValueError("invalid price")
    return d

@dataclass(frozen=True)
class Quote:
    offer_id: int
    vm_capable: bool
    x86_64: bool
    verified: bool
    gpu_count: int
    vram_gb: int
    ram_gb: int
    disk_available_gb: int
    # Verified live total for requested disk and instance; traffic separate.
    hourly_total: str
    traffic_in_per_gb: str
    traffic_out_per_gb: str
    duration_sec: int = 1800
    rx_gb: int = 3
    tx_gb: int = 3
    disk_gb: int = 75

def estimate(q):
    if type(q.offer_id) is not int or q.offer_id<=0: raise ValueError("invalid offer")
    if not all(x is True for x in (q.vm_capable,q.x86_64,q.verified)): raise ValueError("unverified VM quote")
    if q.gpu_count != 1 or q.vram_gb<6 or q.ram_gb<12 or q.disk_available_gb<q.disk_gb or q.disk_gb<75: raise ValueError("resources insufficient")
    if type(q.duration_sec) is not int or not 60<=q.duration_sec<=3600: raise ValueError("invalid duration")
    if not 0<=q.rx_gb<=12 or not 0<=q.tx_gb<=4: raise ValueError("traffic allowance")
    cost=price(q.hourly_total)*Decimal(q.duration_sec)/Decimal(3600)+price(q.traffic_in_per_gb)*q.rx_gb+price(q.traffic_out_per_gb)*q.tx_gb
    if cost>Decimal("0.20"): raise ValueError("over USD 0.20 budget")
    return cost

def build_request(q, order_id, password, tunnel_token, cleanup_registered, access_verified):
    estimate(q)
    if cleanup_registered is not True or access_verified is not True: raise ValueError("privacy and expiry gates not satisfied")
    if not re.fullmatch(r"[a-z0-9-]{6,48}",order_id): raise ValueError("invalid order")
    if not re.fullmatch(r"[A-Za-z0-9_-]{24,96}",password): raise ValueError("invalid session password")
    if not re.fullmatch(r"[A-Za-z0-9_=+/-]{32,8192}",tunnel_token): raise ValueError("invalid temporary tunnel token")
    onstart=("""#!/bin/bash
set -euo pipefail
umask 077
f=$(mktemp /tmp/ajn-selkies-start.XXXXXX)
trap 'rm -f "$f"' EXIT
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --connect-timeout 15 --max-time 60 """+BOOT_URL+""" -o "$f"
printf '%s  %s\\n' """+BOOT_SHA+""" "$f" | sha256sum --check --status
bash "$f"
""")
    return {"image":PINNED_IMAGE,"vm":True,"runtype":"ssh_direct","disk":q.disk_gb,
            "label":"ajn-selkies-"+order_id,"cancel_unavail":True,"target_state":"running",
            "env":{"AJN_LEASE_PASSWORD":password,"AJN_LEASE_TUNNEL_TOKEN":tunnel_token,
                   "AJN_LEASE_SECONDS":str(q.duration_sec)},
            "onstart":onstart}

# Never log the dict returned by build_request: it contains two scoped secrets.
# Official Vast API: PUT /api/v0/asks/{offer_id}/. Only a valid new_contract receipt
# counts as rental; do not retry a network error without reconciling by exact label.
