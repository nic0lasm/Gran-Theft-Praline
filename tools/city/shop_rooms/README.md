# Rooms behind the shop windows

The glass of the kit's shop bays drew the same shelves everywhere. Here are sixteen rooms, one for each kind of trade:
clothes, menswear, shoes, jewels, beauty, phones, bakery, cafe, fast food, agency, pharmacy, grocery, books, salon, home, gallery.

1. `rooms.py <folder> --size 1024 --samples 24` models and renders them with Blender (`pip install bpy`), about a minute
   and a half each on four cores. `--only clothes,shoes` makes some again.
2. `atlas.py <folder> <generated city> <out>` puts them in two pictures and writes the plan of the city that tells each bay its
   room: by the trade of the shop (OpenStreetMap) when it has a name, by groups of three bays otherwise.
3. `../unreal/shop_windows.py` gives them to a copy of the map (`GTP_SHOPS_MAP`, required). It duplicates
   `M_City_ShopInterior` and changes the duplicate only: the original map keeps its shelves.

A room is a picture, not geometry: the glass follows the look to the walls of a box 3 m wide, 4 m deep and 3 m high and reads
the picture there; what stands behind the glass is a second picture on a nearer plane. No triangle and no draw is added,
8 MB of video memory (32 with `GTP_SHOPS_MAX=4096`). The pictures stay out of Git.

No brand and no readable text: the rooms are invented, only the trades are real.
