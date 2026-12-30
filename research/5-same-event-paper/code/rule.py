"""The rule to publish, applied to photographers drawn at random.

A table of links has one row for each photographer: right, wrong, and true links.
"""

import numpy as np

WRONG = 10


def found(s):
    return 100 * s[..., 0] / s[..., 2]


def wrong(s):
    return 100 * s[..., 1] / np.maximum(s[..., 0] + s[..., 1], 1)


def draw(r, times, people, n):
    """How many times each of the n photographers is drawn."""
    return r.multinomial(people, np.ones(n) / n, size=times).astype(float)


def total(W, X):
    return np.einsum("dn,...nk->d...k", W, X)


def gain(W, new, old):
    """95 % interval of the gain in links found, for each draw."""
    wanted, d = new[:, 2], new[:, 0] - old[:, 0]
    t = W @ wanted
    g = (W @ d) / t
    e = np.sqrt((W * (d[None] - g[:, None] * wanted[None]) ** 2).sum(1)) / t
    return 100 * (g - 1.96 * e), 100 * (g + 1.96 * e)


def lowest(W, J, limit, fewest=10):
    """Lowest threshold with few wrong links in every order, for each draw. -1 when there is none.

    J has one table for each order and threshold. An order counts when enough people have a group.
    By date, the last order, this is required.
    """
    w = wrong(total(W, J))
    few = np.einsum("dn,oqn->doq", W, (J[..., 0] + J[..., 1] > 0).astype(float)) < fewest
    ok = ((w <= limit) | few).all(1) & ~few[:, 2]
    return np.where(ok.any(1), ok.argmax(1), -1)
