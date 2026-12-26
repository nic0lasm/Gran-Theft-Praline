// Body of the custom node that gives how much a pixel of a drop shows (opacity of M_RainDrops).
// Rel: the pixel from the camera. Nearest: no drop is drawn closer than this (none on the lens, none in the car).
float Distance = length(Rel);
float Profile = 1.0 - abs(Corner.x * 2.0 - 1.0);
Profile = Profile * Profile * (3.0 - 2.0 * Profile);
float Ends = saturate(Corner.y * (1.0 - Corner.y) * 5.0);
// Drawn wider than it is, a far drop shows less by as much.
float Covered = saturate(Thick / (Distance * PixelAt1));
float Near = saturate((Distance - Nearest) / Nearest);
// The sides of the box: a drop is gone before it changes side.
float3 Room = saturate((Box * 0.5 - abs(Rel)) / 150.0);
return saturate(Strength * Profile * Ends * Covered * Near * Room.x * Room.y * Room.z);
