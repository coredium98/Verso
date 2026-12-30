"""The fixed words, read once. The app would only need the file that this writes, not the text part.

python3 words.py"""

from models import *

OUT = WORK + "study7/words.npz"
SIGNS = {
    "Christmas": [
        "a photo of a decorated Christmas tree",
        "a photo of Christmas decorations",
        "a photo of a Christmas market with lights",
    ],
    "Halloween": [
        "a photo of a carved Halloween pumpkin",
        "a photo of a pumpkin painted for Halloween",
    ],
    "snow": ["a photo of snow on the ground", "a photo of a snowy street in winter", "a photo of people playing in the snow"],
    "baby": ["a photo of a baby", "a photo of a newborn baby", "a photo of someone holding a baby"],
    "child": ["a photo of a child", "a photo of a little boy", "a photo of a little girl", "a photo of children playing"],
    "birthday": ["a photo of a birthday cake with candles", "a photo of a birthday party"],
    "wedding": ["a photo of a bride and groom", "a photo of a wedding"],
    "spring": ["a photo taken in spring", "a photo of trees in blossom", "a photo of spring flowers"],
    "summer": ["a photo taken in summer", "a photo of people at the beach in summer", "a photo of a sunny summer day"],
    "autumn": ["a photo taken in autumn", "a photo of orange autumn leaves", "a photo of fallen leaves"],
    "winter": ["a photo taken in winter", "a photo of bare trees in winter", "a photo of a cold winter day"],
}  # fmt: skip
# What a sign must be more likely than.
ORDINARY = """a photo|a photo of a person|a portrait of a man|a portrait of a woman|a photo of a group of people|a photo of a crowd|a photo of a building|a photo of a church|a photo of a house|a photo of a street|a photo of a city|a photo of a landscape|a photo of a mountain|a photo of a glacier|a photo of the sea|a photo of a beach|a photo of a river|a photo of a forest|a photo of a tree|a photo of a flower|a photo of a garden|a photo of a field|a photo of an animal|a photo of a bird|a photo of a dog|a photo of food|a photo of vegetables|a photo of a market|a photo of a shop|a photo of a car|a photo of a train|a photo of a boat|a photo of a plane|a photo of a room|a photo of a museum|a photo of a painting|a photo of a statue|a photo of a sign|a photo of a document|a photo of a concert|a photo of a stage|a photo of a parade|a photo of people in costumes|a photo of a sports match|a photo of a conference|a photo of a meal|a photo of the sky|a photo of white clouds|a photo of a white wall|a photo of fireworks|a photo at night|a photo of a teenager|a photo of an old person|a photo of a doll|a photo of a toy|a drawing|a photo of a bar|a photo of children in colorful clothes|a photo of a cemetery with crosses|a photo of a wooden sculpture|a photo of pumpkins in a field""".split("|")  # fmt: skip


def scores(whole, words=None):
    """For each sign: how much closer the photo is to it than to the closest ordinary thing."""
    z = words or np.load(OUT)
    v = unit(whole)
    usual = (v @ z["ordinary"].T).max(1)
    return {s: (v @ z[s].T).max(1) - usual for s in SIGNS}


if __name__ == "__main__":
    reader = Words("fp16")
    out = {s: unit(reader.read(t)).astype(np.float32) for s, t in SIGNS.items()}
    np.savez(OUT, ordinary=unit(reader.read(ORDINARY)).astype(np.float32), **out)
    print(
        "kept",
        sum(len(x) for x in SIGNS.values()) + len(ORDINARY),
        "texts,",
        os.path.getsize(OUT) // 1000,
        "KB",
    )
