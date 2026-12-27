// Body of the custom node that places the corners of a drop (world position offset of M_RainDrops).
// Seed: the drop's own three numbers, 0 to 1. Pick: a fourth one. Corner: 0 or 1 on each side of the quad.
// Rel: the vertex before any offset, from the camera. Box, Phase, Line: GTPRainDrops.h. PixelAt1: width of a pixel at 1 cm.
float3 Centre = (frac(Seed + Phase) - 0.5) * Box;
float Shown = Pick < Amount ? 1.0 : 0.0;
float3 Along = Line * (0.6 + 0.6 * frac(Pick * 97.0));
float3 Side = cross(Along, Centre);
Side = Side / max(length(Side), 0.001);
// Three pixels at least from edge to edge, soft on both sides: a line of about one pixel, that does not flicker.
float Across = max(Thick, length(Centre) * PixelAt1) * 3.0;
return Centre + (Along * (Corner.y - 0.5) + Side * (Across * (Corner.x - 0.5))) * Shown - Rel;
