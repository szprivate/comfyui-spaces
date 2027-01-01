// Spaces aperture family. Regenerate the standalone SVGs with node checks/space_logos.mjs --write.
export const SPACE_COLORS = {
    "viewer": "#5b9bf0",
    "3d": "#79b84e",
    "matchmove": "#a5f254",
    "motion": "#a487ea",
    "comp": "#3bb8a6",
    "paint": "#e06c8c",
    "edit": "#e0a53c",
    "automation": "#42c5ca",
    "farm": "#8fa6c4",
    "agent": "#32bdda",
};

const glyphs = {
    "automation": '<rect x="29" y="44" width="12" height="12" rx="3"/><path d="M41 50h10V38h9M51 50v12h9"/><rect x="60" y="32" width="12" height="12" rx="3"/><rect x="60" y="56" width="12" height="12" rx="3"/>',
    // Cut the eyes out of the face so they stay distinct at sidebar size.
    "agent": '<path d="M50 40V32" stroke-width="5"/><circle cx="50" cy="31" r="4" fill="currentColor" stroke="none"/>'
        + '<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M38 38H62Q71 38 71 47V57Q71 66 62 66H38Q29 66 29 57V47Q29 38 38 38Z M39 47H46V57H39Z M54 47H61V57H54Z"/>',
    "viewer": '<path d="M30 50 Q50 26 70 50 Q50 74 30 50Z"/><circle cx="50" cy="50" r="6" fill="currentColor" stroke="none"/>',
    "3d": '<path d="M50 31 66 40.5V59.5L50 69 34 59.5V40.5ZM34 40.5 50 50 66 40.5 M50 50V69"/>',
    "matchmove": '<circle cx="50" cy="50" r="13"/><path d="M50 29V37M50 63V71M29 50H37M63 50H71"/>',
    "motion": '<circle cx="61" cy="50" r="10.5"/><path d="M34 42H46M28 50H43M34 58H46"/>',
    "comp": '<path d="M40 43 50 50 60 43M50 50V60"/><circle cx="36" cy="40" r="5.3"/><circle cx="64" cy="40" r="5.3"/><circle cx="50" cy="65" r="5.3"/>',
    "paint": '<path d="M46 50Q54 40 65 32C69 29 71 32 68 36Q61 47 52 55Q50 51 46 50Z"/><path fill="currentColor" stroke="none" d="M30 68C38 64 32 57 40 54C50 50 55 64 43 68Q37 70 30 68Z"/>',
    "edit": '<path d="M50 29V71"/><rect x="29" y="38" width="31" height="9" rx="2"/><rect x="40" y="53" width="31" height="9" rx="2"/>',
    "farm": '<g transform="translate(30 36)"><rect width="40" height="11" rx="3"/><path d="M26 5.5h.1M33 5.5h.1" stroke-width="4"/></g><g transform="translate(30 53)"><rect width="40" height="11" rx="3"/><path d="M26 5.5h.1M33 5.5h.1" stroke-width="4"/></g>',
};

const blade = "M1 50C1 28 16 9 36 3 C49 -1 61 10 70 27 C51 12 16 22 1 50Z";
// The master has a round outer edge and a smaller opening than the Space badges.
const masterBlade = "M1 48A49 49 0 0 1 48 1C60 7 68 18 70 29C55 16 19 21 1 48Z";

export function spaceColor(kind) {
    return SPACE_COLORS[kind] || "";
}

function aperture(color) {
    return [0, 90, 180, 270].map(angle =>
        `<g transform="rotate(${angle} 50 50)"><path fill="${color || "currentColor"}" d="${color ? blade : masterBlade}"/></g>`
    ).join("");
}

export function spaceIconSvg(kind, size = 24) {
    const master = kind === "spaces";
    if (!master && !Object.hasOwn(glyphs, kind)) return "";
    const color = spaceColor(kind);
    const glyph = master ? "" : `<g stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" fill="none">${glyphs[kind]}</g>`;
    return svg(size, aperture(color) + (glyph ? `<g color="${color}">${glyph}</g>` : ""));
}

function svg(size, body) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">${body}</svg>`;
}

// Standalone files and favicons have no parent from which to inherit ink.
export function standaloneLogo(size, white = false) {
    const ink = white ? "#faf9f7" : "#191a1c";
    const adaptive = white ? "" : "@media(prefers-color-scheme:dark){:root{color:#faf9f7}}";
    return svg(size, `<style>:root{color:${ink}}${adaptive}</style>` + aperture());
}

export const spacesLogoUrl = "data:image/svg+xml," + encodeURIComponent(standaloneLogo(64));

export function brandSpacesWindow(doc) {
    doc.title = "Spaces";
    const icon = doc.createElement("link");
    icon.rel = "icon";
    icon.href = spacesLogoUrl;
    doc.head.append(icon);
}

// The emoji the spaces' tab labels have carried in front of the name. The
// labels keep them (they are saved, and agentY reads them); the tab draws the
// icon in their place.
const SPACE_EMOJI = ["\u{1F5A5} ", "\u{1F5BC}️", "\u{1F5BC}", "✂️", "✂", "\u{1F58C}️", "\u{1F58C}", "\u{1F3AC}", "\u{1F39E}\u{FE0F}", "\u{1F39E}", "\u{1F9CA}"];

/** A space tab's label without the emoji in front of it. */
export function stripSpaceEmoji(label) {
    const s = String(label == null ? "" : label);
    for (const e of SPACE_EMOJI) if (s.startsWith(e)) return s.slice(e.length).replace(/^\s+/, "");
    return s;
}
