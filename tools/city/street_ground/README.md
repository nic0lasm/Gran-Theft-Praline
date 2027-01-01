# The real ground of the streets

In the generated map a street is plain beige asphalt between two plain pavements. Rue Émile-Zola is paved from wall to
wall with grey, blue and pink granite setts, between two rows of flat pale stones; the crossing with rue des Archers is dark
patched asphalt, with rounded kerbs. This tool lays them flat from the pictures taken in the street.

1. `python3 build.py rue-emile-zola --pano <pictures> --terrain <terrain.glb> --out <folder>` reads the street
   pictures (`../photo_fronts/street.py` fetches them) at the poses of the JSON file, set to a centimetre or two on each
   other. Each texel takes the nearest picture; the slow light of all of them is shared, so the seams go. Cars,
   bicycles, tree guards and passers-by are covered with a clean stretch of the same street (`cover`); a cover that ends with `true` takes it
   from the nearest picture, in the tones around it. It writes
   `T_StreetGround.png` (64 pixels a metre) and `streets.json`, which says where each piece goes.
2. `../unreal/place_square_ground.py` lays them with the ground of the square, in the same duplicate of
   `M_City_Ground`, under the wet and the puddles, on every piece of ground they cross (`GTP_STREET_GROUND_DIR`).
   The joints read a little lower than the stones, from the same picture. `GTP_STREET_GROUND=0` leaves the streets as they were.

Rue de Brest (`rue-de-brest.json`, 93 m, 80 pixels a metre) is a street in use: cars parked all along, bollards, passers-by.
Its pieces say `"vote": true`: each texel takes what most pictures agree on, so whatever moves or stands up from the
ground goes away by itself. `body` is then a box, [along, across] in metres, what the car of the camera hides round it.

Several streets go together: `GTP_STREET_GROUND_DIR` takes their folders, separated as in PATH; each keeps its own picture.

A picture of 4096 x 2048 is about 5.3 MB of video memory. There is room left on it for another street of the same width.

The file stays out of Git, like the other generated city files. It is made with pictures of nuxper_np (Panoramax), listed in
`../photo_fronts/credits.csv` under `ground-rue-emile-zola`: it is itself under CC BY-SA 4.0. Rue de Brest comes from pictures of the
Métropole de Lyon (Licence Ouverte 2.0), under `ground-rue-de-brest`.
