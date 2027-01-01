"""Portable discovery for installed Agent and MCP clients. No graph execution."""
from functools import lru_cache
import json
from pathlib import Path


@lru_cache(maxsize=1)
def catalogue():
    return json.loads(Path(__file__).with_name("automation_catalog.json").read_text(encoding="utf-8"))


def automation_capabilities(query: str = "", detail: bool = False) -> str:
    """Discover Spaces Automation nodes by id, name or category. Use detail for typed ports and defaults.

    This is read-only. Workflows run only in the artist's Automation tab.
    """
    data = catalogue()
    nodes = []
    for key, node in data["nodes"].items():
        if query.lower() not in " ".join((key, node["name"], node["category"])).lower():
            continue
        nodes.append(node if detail else [key, node["name"], node["category"]])
    result = {"version": data["version"], "nodes": nodes}
    if detail and any(n["id"] == "structured" for n in nodes):
        result.update({k: data[k] for k in ("agentInputs", "agentOutputs", "permissions")})
    return json.dumps(result, ensure_ascii=False)
