"""Pictures of maps in MapLibre styles, without a graphics card, a browser or a display.

    import blood_map

    map = blood_map.Map("https://tiles.openfreemap.org/styles/liberty", center=(126.978, 37.5665), zoom=14)
    map.render().save("seoul.png")

https://github.com/chungjung-d/blood-map has more.
"""

from ._fetch import FetchError, Files, Http
from ._library import LibraryError
from ._map import Fetch, IncompleteError, Map, StyleError, View
from ._picture import Picture

__all__ = ["Fetch", "FetchError", "Files", "Http", "IncompleteError", "LibraryError", "Map", "Picture", "StyleError", "View"]
