"""From a print of the face to how likely each age is, from 0 to 100.

A photo of FairFace says "between 20 and 29" and teaches only that. The ages of training are made
equally frequent, so the answer follows the face and not the habits of the collection."""

import numpy as np
from scipy.optimize import minimize

AGES = np.arange(101)
# Smooth curves over the ages, closer together for children, who change faster.
MIDDLES = np.array([0, 2, 4, 7, 10, 13, 16, 19, 23, 28, 34, 41, 49, 58, 68, 79, 92])
_width = np.gradient(MIDDLES).clip(2)
CURVES = np.exp(-0.5 * ((AGES[:, None] - MIDDLES) / _width) ** 2)
CURVES /= CURVES.sum(1, keepdims=True)
FAIRFACE = np.array(
    [(0, 2), (3, 9), (10, 19), (20, 29), (30, 39), (40, 49), (50, 59), (60, 69), (70, 100)]
)


def labels(low, high):
    """Which ages each photo allows."""
    return ((AGES >= np.asarray(low)[:, None]) & (AGES <= np.asarray(high)[:, None])).astype(
        np.float64
    )


def balance(allowed):
    """Every age weighs the same in the end."""
    share = allowed / allowed.sum(1, keepdims=True)
    density = np.convolve(share.sum(0), np.ones(5) / 5, "same") + 1e-9
    w = (share / density).sum(1)
    return (w / w.mean()).clip(0, 10)


class Age:
    def __init__(self, strength=1e-3):
        self.strength, self.heat = strength, 1.0

    def fit(self, x, allowed, weight=None):
        self.middle, self.spread = x.mean(0), x.std() + 1e-9
        z = (x - self.middle) / self.spread
        weight = balance(allowed) * (1 if weight is None else weight)
        weight = weight / weight.sum()
        k, d = CURVES.shape[1], z.shape[1]

        def cost(flat):
            w, b = flat[: k * d].reshape(k, d), flat[k * d :]
            s = (z @ w.T + b) @ CURVES.T
            s -= s.max(1, keepdims=True)
            p = np.exp(s)
            p /= p.sum(1, keepdims=True)
            inside = (p * allowed).sum(1) + 1e-12
            g = (weight[:, None] * (p - p * allowed / inside[:, None])) @ CURVES
            loss = -(weight * np.log(inside)).sum() + self.strength * (w**2).sum()
            return loss, np.concatenate([(g.T @ z + 2 * self.strength * w).ravel(), g.sum(0)])

        self.flat = minimize(
            cost, np.zeros(k * d + k), jac=True, method="L-BFGS-B", options=dict(maxiter=300)
        ).x
        self.w, self.b = self.flat[: k * d].reshape(k, d), self.flat[k * d :]
        return self

    def likelihood(self, x):
        s = ((x - self.middle) / self.spread @ self.w.T + self.b) @ CURVES.T / self.heat
        p = np.exp(s - s.max(1, keepdims=True))
        return p / p.sum(1, keepdims=True)


def middle(p):
    """The age with as much below as above."""
    return (p.cumsum(1) < 0.5).sum(1)


def surprise(p, age):
    """Lower is better. A birth in December makes someone one year younger than the years say."""
    age = np.asarray(age).astype(int)
    rows = np.arange(len(age))
    return -np.log((p[rows, age] + p[rows, np.maximum(age - 1, 0)]) / 2 + 1e-6)


def shortest(p, held=0.85):
    """The shortest range of ages that holds this part of the likelihood, as Verso does for years."""
    out = []
    for q in p:
        c = np.concatenate([[0], q.cumsum()])
        best = (0, 100)
        for a in range(101):
            b = int(np.searchsorted(c, c[a] + held * c[-1]))
            if b <= 101 and b - 1 - a < best[1] - best[0]:
                best = (a, b - 1)
        out.append(best)
    return np.array(out)
