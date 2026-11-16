# Mirabelle

Mirabelle is a tool for displaying image volumes and applying masks.

## Purpose

It is intended to remove PHI from medical images. The tool is being used by the Department of Biomedical Informatics at the University of Arkansas for Medical Sciences.

## Appearance

Open **Appearance** in the header to choose **Light**, **Dark**, or **System**
mode and one of 29 themes. **Black**, **White**, and **Gray** offer neutral
surfaces and grayscale accents. Selecting Black also selects dark mode;
White selects light mode. Gray follows the current display mode.

**Background brightness** offers **Darkest**, **Darker**, **Default**,
**Brighter**, and **Brightest**. It adjusts the interface's panels, menus, and
control surfaces, with live swatches for the current theme. Default preserves
the theme's original brightness. This choice is saved independently of theme,
contrast, accent brightness, and selected-button style. Image brightness stays
under the viewer's Window controls.

**Accent color** offers **Theme** and twenty named colors independently of the
background theme: **Orange**, **Red**, **Blue**, **Green**, **Cyan**, **Violet**,
**Pink**, **Gold**, **Amber**, **Coral**, **Crimson**, **Tangerine**, **Lime**,
**Mint**, **Teal**, **Turquoise**, **Sky**, **Indigo**, **Lavender**, and
**Magenta**. Choose a named accent to add color to Black, White, or Gray; Theme
keeps their grayscale accents.

**Accent saturation** offers **Muted**, **Balanced**, **Vivid**, **Bold**, and
**Electric** with visibly different intensities. **Accent brightness** offers
**Natural**, **Bright**, and **Neon**. These settings also update the interface's
orange, red, blue, and green status colors. The live color preview shows each
change. Vivid and Bright are the defaults, and choices are saved independently
of theme, contrast, and size. Bright color fills use separately calculated
readable text colors. Image overlays retain their established colors.

**Vivid colors** adds **Ultramarine** (blue/tangerine), **Fuchsia** (pink/cyan),
**Emerald** (green/amber), **Saffron** (gold/indigo), **Cherry** (red/turquoise),
and **Amethyst** (violet/lime).

Six complementary color pairings add **Aurora** (teal/coral), **Sunset**
(violet/apricot), **Lagoon** (blue/sand), **Citrus** (lime/amber), **Blossom**
(plum/sage), and **Terracotta** (clay/sea glass). The fourteen existing palettes
remain available under **Classic palettes**. Previews show both accent colors
and follow the selected display mode. Graphite is the default for new
preferences; existing saved choices are retained. System mode tracks your
device's appearance. Preferences are saved in this browser and
apply across viewer workflows, filters, and notifications. Interface themes
leave image rendering presets and mask overlay colors unchanged.

**Contrast** offers **Low**, **Standard**, and **High** for interface text,
borders, and control highlights. Low keeps the softer appearance and is the
default. Contrast is saved independently of display mode, color theme, and size.

**Shadows** offers **Off** (the default) for flat controls, panels, and menus,
or **On** for subtle depth. The choice is saved independently of the other
appearance settings.

**Selected buttons** offers **Bright** (the default) for solid accent fills,
or **Subtle** for softer tints. This setting is independent of Shadows.

Theme accents highlight active tools, primary actions, sliders, and panel
headings. Secondary accents add complementary color to section headings and
header surfaces. Graphite pairs neutral surfaces with blue and warm amber. Accent colors
stay prominent at every contrast level while the setting controls text and
surface separation.

**Interface size** offers **Standard (100%)**, **Large (115%)**, and
**Extra large (130%)** for larger text, buttons, and panels. This is a manual,
saved preference; screen resolution does not choose the size automatically.

On screens up to 1100 pixels wide, Tools and Details open as drawers. On phones,
filters fold away and portrait volume viewports stack in a scrollable viewer.
The layout supports safe areas, touch controls, and portrait/landscape changes.
See [responsive layouts](docs/responsive-layout.md) for the breakpoints and
phone, iPad, and desktop verification matrix.

The header and home footer show the Mirabelle "Cluster, stem" logo: three plums
in three golds with a short brown stem, beside a lowercase "mirabelle" wordmark
set in Lexend SemiBold and stored as vector outlines. Dark themes use a lighter
stem and cream lettering. The favicon is the plum mark on its own.

The home-page footer includes the original UAMS vector logo, linked to the
university homepage. The unmodified artwork comes from
[UAMS Creative Services](https://communications.uams.edu/creative-services/kb/uams-logos/)
and uses the official light lettering in dark mode and black lettering in light
mode, directly on the footer background. Both retain the original red accent.
