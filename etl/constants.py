"""Curated VALORANT tactical taxonomy for VectorScout.

Every ability is classified strictly by physical deployment mechanics:
- placeable: Short-range world-anchored utility (Cypher, Killjoy, Vyse, Chamber, Deadlock, Sage).
  Projected via 3D aim ray onto the empirical walkable/wall-boundary map grid.
- molly_damage: Thrown damaging projectiles/zones. Eligible for damage-event impact calibration
  with 80/20 holdout MAE verification against GRID player-damaged-player events.
- recon: Information-gathering throws/drones (Sova, Fade, KAY/O, Skye, Tejo, Gekko).
  Rendered as observed cast origin + exact 3D aim corridor cone (never fabricated impact).
- smoke: Vision blockers / walls (Omen, Astra, Brimstone, Clove, Viper, Harbor, Jett).
  Rendered as observed cast origin + aim corridor (or zone for tactical map smokes).
- flash: Blinds / nearsights (Breach, Yoru, Phoenix, Skye, KAY/O, Omen, Gekko, Vyse).
- cc: Stuns / slows / pulls / gravnets (Breach, Astra, Deadlock, Neon, Fade, Sage).
- mobility: Dashes / teleports / satchels (Jett, Raze, Yoru, Omen, Chamber, Neon, Waylay).
- ultimate: High-impact ultimates.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, Set


@dataclass(frozen=True)
class AbilityMeta:
    ability_id: str
    display_name: str
    agent: str
    role: str  # Sentinel, Initiator, Controller, Duelist
    category: str  # placeable, molly_damage, recon, smoke, flash, cc, mobility, ultimate
    max_range_cm: float  # Authentic placement or nominal corridor visualization range (100 cm = 1 m)
    damage_calibratable: bool = False
    is_sentinel_setup: bool = False


ABILITY_TAXONOMY: Dict[str, AbilityMeta] = {
    # --- PLACEABLE SENTINEL / ANCHOR UTILITY (Priority #1) ---
    "trapwire": AbilityMeta("trapwire", "Trapwire", "Cypher", "Sentinel", "placeable", 850.0, False, True),
    "spycam": AbilityMeta("spycam", "Spycam", "Cypher", "Sentinel", "placeable", 1050.0, False, True),
    "cyber-cage": AbilityMeta("cyber-cage", "Cyber Cage", "Cypher", "Sentinel", "placeable", 1150.0, False, True),
    "turret": AbilityMeta("turret", "Turret", "Killjoy", "Sentinel", "placeable", 750.0, True, True),
    "alarmbot": AbilityMeta("alarmbot", "Alarmbot", "Killjoy", "Sentinel", "placeable", 750.0, False, True),
    "nanoswarm": AbilityMeta("nanoswarm", "Nanoswarm", "Killjoy", "Sentinel", "molly_damage", 1800.0, True, True),
    "lockdown": AbilityMeta("lockdown", "Lockdown", "Killjoy", "Sentinel", "placeable", 550.0, False, True),
    "arc-rose": AbilityMeta("arc-rose", "Arc Rose", "Vyse", "Sentinel", "placeable", 1100.0, False, True),
    "shear": AbilityMeta("shear", "Shear", "Vyse", "Sentinel", "placeable", 1000.0, False, True),
    "razorvine": AbilityMeta("razorvine", "Razorvine", "Vyse", "Sentinel", "molly_damage", 1600.0, True, True),
    "trademark": AbilityMeta("trademark", "Trademark", "Chamber", "Sentinel", "placeable", 850.0, False, True),
    "rendezvous": AbilityMeta("rendezvous", "Rendezvous", "Chamber", "Sentinel", "placeable", 700.0, False, True),
    "sonic-sensor": AbilityMeta("sonic-sensor", "Sonic Sensor", "Deadlock", "Sentinel", "placeable", 900.0, False, True),
    "barrier-mesh": AbilityMeta("barrier-mesh", "Barrier Mesh", "Deadlock", "Sentinel", "placeable", 1300.0, False, True),
    "barrier-orb": AbilityMeta("barrier-orb", "Barrier Orb", "Sage", "Sentinel", "placeable", 950.0, False, True),
    "poison-cloud": AbilityMeta("poison-cloud", "Poison Cloud", "Viper", "Controller", "placeable", 1350.0, False, True),

    # --- DAMAGING THROWN / RANGED UTILITY (Damage-Calibratable) ---
    "incendiary": AbilityMeta("incendiary", "Incendiary", "Brimstone", "Controller", "molly_damage", 2600.0, True, False),
    "snake-bite": AbilityMeta("snake-bite", "Snake Bite", "Viper", "Controller", "molly_damage", 2400.0, True, True),
    "paint-shells": AbilityMeta("paint-shells", "Paint Shells", "Raze", "Duelist", "molly_damage", 2000.0, True, False),
    "boom-bot": AbilityMeta("boom-bot", "Boom Bot", "Raze", "Duelist", "molly_damage", 1600.0, True, False),
    "shock-bolt": AbilityMeta("shock-bolt", "Shock Bolt", "Sova", "Initiator", "molly_damage", 2800.0, True, False),
    "guided-salvo": AbilityMeta("guided-salvo", "Guided Salvo", "Tejo", "Initiator", "molly_damage", 2600.0, True, False),
    "aftershock": AbilityMeta("aftershock", "Aftershock", "Breach", "Initiator", "molly_damage", 1600.0, True, False),
    "frag-ment": AbilityMeta("frag-ment", "FRAG/ment", "KAY/O", "Initiator", "molly_damage", 2000.0, True, False),
    "mosh-pit": AbilityMeta("mosh-pit", "Mosh Pit", "Gekko", "Initiator", "molly_damage", 2000.0, True, False),
    "hot-hands": AbilityMeta("hot-hands", "Hot Hands", "Phoenix", "Duelist", "molly_damage", 1900.0, True, False),
    "special-delivery": AbilityMeta("special-delivery", "Special Delivery", "Tejo", "Initiator", "molly_damage", 1800.0, True, False),

    # --- RECON / INFO UTILITY (Observed Cast Origin + Aim Corridor) ---
    "recon-bolt": AbilityMeta("recon-bolt", "Recon Bolt", "Sova", "Initiator", "recon", 2800.0, False, False),
    "owl-drone": AbilityMeta("owl-drone", "Owl Drone", "Sova", "Initiator", "recon", 1600.0, False, False),
    "haunt": AbilityMeta("haunt", "Haunt", "Fade", "Initiator", "recon", 2200.0, False, False),
    "prowler": AbilityMeta("prowler", "Prowler", "Fade", "Initiator", "recon", 1600.0, False, False),
    "zero-point": AbilityMeta("zero-point", "ZERO/point", "KAY/O", "Initiator", "recon", 2400.0, False, False),
    "stealth-drone": AbilityMeta("stealth-drone", "Stealth Drone", "Tejo", "Initiator", "recon", 1600.0, False, False),
    "trailblazer": AbilityMeta("trailblazer", "Trailblazer", "Skye", "Initiator", "recon", 1500.0, False, False),
    "wingman": AbilityMeta("wingman", "Wingman", "Gekko", "Initiator", "recon", 1600.0, False, False),

    # --- SMOKES & WALLS ---
    "dark-cover": AbilityMeta("dark-cover", "Dark Cover", "Omen", "Controller", "smoke", 2600.0, False, False),
    "sky-smoke": AbilityMeta("sky-smoke", "Sky Smoke", "Brimstone", "Controller", "smoke", 2600.0, False, False),
    "ruse": AbilityMeta("ruse", "Ruse", "Clove", "Controller", "smoke", 2400.0, False, False),
    "stars": AbilityMeta("stars", "Stars", "Astra", "Controller", "smoke", 2500.0, False, True),
    "nebula-dissipate": AbilityMeta("nebula-dissipate", "Nebula", "Astra", "Controller", "smoke", 2200.0, False, False),
    "toxic-screen": AbilityMeta("toxic-screen", "Toxic Screen", "Viper", "Controller", "smoke", 2800.0, False, True),
    "high-tide": AbilityMeta("high-tide", "High Tide", "Harbor", "Controller", "smoke", 2600.0, False, False),
    "cascade": AbilityMeta("cascade", "Cascade", "Harbor", "Controller", "smoke", 2000.0, False, False),
    "cove": AbilityMeta("cove", "Cove", "Harbor", "Controller", "smoke", 1800.0, False, False),
    "cloudburst": AbilityMeta("cloudburst", "Cloudburst", "Jett", "Duelist", "smoke", 1400.0, False, False),
    "fast-lane": AbilityMeta("fast-lane", "Fast Lane", "Neon", "Duelist", "smoke", 1800.0, False, False),
    "blaze": AbilityMeta("blaze", "Blaze", "Phoenix", "Duelist", "smoke", 1600.0, False, False),
    "contingency": AbilityMeta("contingency", "Contingency", "Iso", "Duelist", "smoke", 1600.0, False, False),

    # --- FLASHES ---
    "flashpoint": AbilityMeta("flashpoint", "Flashpoint", "Breach", "Initiator", "flash", 1800.0, False, False),
    "paranoia": AbilityMeta("paranoia", "Paranoia", "Omen", "Controller", "flash", 2200.0, False, False),
    "blindside": AbilityMeta("blindside", "Blindside", "Yoru", "Duelist", "flash", 1800.0, False, False),
    "flash-drive": AbilityMeta("flash-drive", "FLASH/drive", "KAY/O", "Initiator", "flash", 1800.0, False, False),
    "guiding-light": AbilityMeta("guiding-light", "Guiding Light", "Skye", "Initiator", "flash", 2000.0, False, False),
    "dizzy": AbilityMeta("dizzy", "Dizzy", "Gekko", "Initiator", "flash", 1800.0, False, False),
    "curveball": AbilityMeta("curveball", "Curveball", "Phoenix", "Duelist", "flash", 1400.0, False, False),
    "leer": AbilityMeta("leer", "Leer", "Reyna", "Duelist", "flash", 1600.0, False, False),

    # --- CROWD CONTROL / STUNS / SLOWS ---
    "fault-line": AbilityMeta("fault-line", "Fault Line", "Breach", "Initiator", "cc", 2600.0, False, False),
    "nova-pulse": AbilityMeta("nova-pulse", "Nova Pulse", "Astra", "Controller", "cc", 2200.0, False, False),
    "gravity-well": AbilityMeta("gravity-well", "Gravity Well", "Astra", "Controller", "cc", 2200.0, False, False),
    "gravnet": AbilityMeta("gravnet", "GravNet", "Deadlock", "Sentinel", "cc", 1800.0, False, False),
    "relay-bolt": AbilityMeta("relay-bolt", "Relay Bolt", "Neon", "Duelist", "cc", 1800.0, False, False),
    "slow-orb": AbilityMeta("slow-orb", "Slow Orb", "Sage", "Sentinel", "cc", 1900.0, False, False),
    "seize": AbilityMeta("seize", "Seize", "Fade", "Initiator", "cc", 1900.0, False, False),
    "meddle": AbilityMeta("meddle", "Meddle", "Clove", "Controller", "cc", 1700.0, False, False),
    "undercut": AbilityMeta("undercut", "Undercut", "Iso", "Duelist", "cc", 2000.0, False, False),
    "stim-beacon": AbilityMeta("stim-beacon", "Stim Beacon", "Brimstone", "Controller", "cc", 900.0, False, False),

    # --- MOBILITY / SELF ---
    "blast-pack": AbilityMeta("blast-pack", "Blast Pack", "Raze", "Duelist", "mobility", 700.0, True, False),
    "tailwind": AbilityMeta("tailwind", "Tailwind", "Jett", "Duelist", "mobility", 900.0, False, False),
    "updraft": AbilityMeta("updraft", "Updraft", "Jett", "Duelist", "mobility", 500.0, False, False),
    "gatecrash": AbilityMeta("gatecrash", "Gatecrash", "Yoru", "Duelist", "mobility", 2000.0, False, False),
    "fakeout": AbilityMeta("fakeout", "Fakeout", "Yoru", "Duelist", "mobility", 1500.0, False, False),
    "shrouded-step": AbilityMeta("shrouded-step", "Shrouded Step", "Omen", "Controller", "mobility", 1400.0, False, False),
    "high-gear": AbilityMeta("high-gear", "High Gear", "Neon", "Duelist", "mobility", 900.0, False, False),

    # --- ULTIMATES ---
    "showstopper": AbilityMeta("showstopper", "Showstopper", "Raze", "Duelist", "ultimate", 2200.0, True, False),
    "hunter's-fury": AbilityMeta("hunter's-fury", "Hunter's Fury", "Sova", "Initiator", "ultimate", 3500.0, True, False),
    "orbital-strike": AbilityMeta("orbital-strike", "Orbital Strike", "Brimstone", "Controller", "ultimate", 2800.0, True, False),
    "armageddon": AbilityMeta("armageddon", "Armageddon", "Tejo", "Initiator", "ultimate", 2800.0, True, False),
    "rolling-thunder": AbilityMeta("rolling-thunder", "Rolling Thunder", "Breach", "Initiator", "ultimate", 2800.0, False, False),
    "nightfall": AbilityMeta("nightfall", "Nightfall", "Fade", "Initiator", "ultimate", 2800.0, False, False),
    "viper's-pit": AbilityMeta("viper's-pit", "Viper's Pit", "Viper", "Controller", "ultimate", 900.0, False, True),
    "steel-garden": AbilityMeta("steel-garden", "Steel Garden", "Vyse", "Sentinel", "ultimate", 1400.0, False, True),
    "from-the-shadows": AbilityMeta("from-the-shadows", "From The Shadows", "Omen", "Controller", "ultimate", 2500.0, False, False),
    "neural-theft": AbilityMeta("neural-theft", "Neural Theft", "Cypher", "Sentinel", "ultimate", 900.0, False, False),
    "annihilation": AbilityMeta("annihilation", "Annihilation", "Deadlock", "Sentinel", "ultimate", 2000.0, True, False),
    "seekers": AbilityMeta("seekers", "Seekers", "Skye", "Initiator", "ultimate", 1800.0, False, False),
    "thrash": AbilityMeta("thrash", "Thrash", "Gekko", "Initiator", "ultimate", 1600.0, False, False),
    "reckoning": AbilityMeta("reckoning", "Reckoning", "Harbor", "Controller", "ultimate", 2000.0, False, False),
    "null-cmd": AbilityMeta("null-cmd", "NULL/cmd", "KAY/O", "Initiator", "ultimate", 1400.0, False, False),
    "dimensional-drift": AbilityMeta("dimensional-drift", "Dimensional Drift", "Yoru", "Duelist", "ultimate", 1200.0, False, False),
    "not-dead-yet": AbilityMeta("not-dead-yet", "Not Dead Yet", "Clove", "Controller", "ultimate", 500.0, False, False),
    "resurrection": AbilityMeta("resurrection", "Resurrection", "Sage", "Sentinel", "ultimate", 500.0, False, False),
    "kill-contract": AbilityMeta("kill-contract", "Kill Contract", "Iso", "Duelist", "ultimate", 2200.0, False, False),
    "tour-de-force": AbilityMeta("tour-de-force", "Tour De Force", "Chamber", "Sentinel", "ultimate", 3000.0, True, False),
    "blade-storm": AbilityMeta("blade-storm", "Blade Storm", "Jett", "Duelist", "ultimate", 2400.0, True, False),
    "overdrive": AbilityMeta("overdrive", "Overdrive", "Neon", "Duelist", "ultimate", 2200.0, True, False),
}

TRACKED_WEAPONS: Set[str] = {"operator", "odin", "outlaw"}

THREE_SITE_MAPS: Set[str] = {"haven", "lotus"}

# Priority teams always guaranteed full dossiers + mini-replays
PRIORITY_TEAM_IDS: Set[str] = {
    "79",     # Cloud9 (VCT Americas)
    "3429",   # Cloud9 GC (Game Changers NA)
    "96",     # G2 Esports
    "1079",   # Sentinels
    "97",     # NRG
    "81",     # MIBR (1)
    "95",     # Leviatán Esports
    "93",     # 100 Thieves
    "94",     # Evil Geniuses
    "92",     # FURIA
    "1078",   # KRÜ Esports
    "3530",   # G2 Gozen
    "52324",  # FlyQuest Red
    "55259",  # 100 Thieves GC
    "53005",  # Team Liquid Visa
    "53638",  # Made In Brazil (GC)
    "3416",   # VISA KRÜ Blaze
    "55796",  # SEN Otters
    "3612",   # Ghost Gaming
}

# Round timing windows (seconds relative to round-ended-freezetime)
# pre_round: t < 0 (buy phase)
# early: 0 <= t < 20 (first contact / aggressive holds)
# mid: 20 <= t < 40 (default / mid-round utility)
# late: t >= 40 (execute / post-plant / retake)
TIME_BUCKETS = ("pre", "0-20s", "20-40s", "40s+")


def classify_time_bucket(t_sec: float) -> str:
    if t_sec < 0.0:
        return "pre"
    if t_sec < 20.0:
        return "0-20s"
    if t_sec < 40.0:
        return "20-40s"
    return "40s+"


def get_ability_meta(ability_id: str) -> AbilityMeta:
    if ability_id in ABILITY_TAXONOMY:
        return ABILITY_TAXONOMY[ability_id]
    nice = ability_id.replace("-", " ").title()
    return AbilityMeta(ability_id, nice, "Unknown", "Flex", "recon", 1600.0, False, False)
