import numpy as np
from scipy.integrate import solve_ivp

def r_squared(y_data: np.ndarray, y_fit: np.ndarray) -> float:
    """Coefficient of determination R²."""
    ss_res = np.sum((y_data - y_fit) ** 2)
    ss_tot = np.sum((y_data - np.mean(y_data)) ** 2)
    return 1.0 - ss_res / ss_tot if ss_tot != 0 else float("nan")


def rmse_mae(residuals: np.ndarray):
    """Root-mean-square error and mean-absolute error from residuals."""
    rmse = float(np.sqrt(np.mean(residuals ** 2)))
    mae = float(np.mean(np.abs(residuals)))
    return rmse, mae


def normalise_transmission(T: np.ndarray, frac: float = 0.1) -> np.ndarray:
    """
    Normalise by the mean of the outer `frac` fraction of data points
    (both tails), which should be far from focus and therefore linear.
    Falls back to first-5 if there are fewer than 10 points.
    """
    n = len(T)
    if n < 10:
        return T / np.mean(T[:5]) if n >= 5 else T / T[0]
    n_tail = max(1, int(n * frac))
    baseline = np.mean(np.concatenate([T[:n_tail], T[-n_tail:]]))
    #norm = max(T)
    return T / baseline
    #return T / norm


# ── physical models ─────────────────────────────────────────────────────────

def ca_transmittance(z: np.ndarray, phi: float, z_R: float) -> np.ndarray:
    """
    Closed-Aperture Z-scan transmittance (Sheik-Bahae 1990, Eq. 5).

        T(z) ≈ 1 + 4 φ x / [(x² + 9)(x² + 1)]

    where x = z / z_R and φ = k · n2 · I0 · Leff  (on-axis nonlinear phase).

    Sign convention
    ---------------
    φ > 0  →  n2 > 0  (self-focusing) → pre-focal peak, post-focal valley.
    φ < 0  →  n2 < 0  (self-defocusing) → valley then peak.

    Valid for |φ| ≤ π (small-phase approximation).
    """
    x = z / z_R
    return 1.0 + (4.0 * phi * x) / ((x**2 + 9.0) * (x**2 + 1.0))


def oa_transmittance(
    z: np.ndarray,
    alpha0: float,
    beta: float,
    alpha_s: float,
    Is: float,
    gamma: float,
    I0: float,
    Leff: float,
    z_R: float,
    progress_cb=None,
):
    """
    Open-Aperture Z-scan transmission obtained by numerically solving

        dI/dl = -(alpha0 + beta*I + alpha_s/(1 + I/Is) + gamma*I^2)*I

    using RK45.

    Parameters
    ----------
    alpha0  : Linear absorption coefficient (cm^-1)
    beta    : Two-photon absorption coefficient (cm/W)
    alpha_s : Saturable absorption coefficient (cm^-1)
    Is      : Saturation intensity (W/cm^2)
    gamma   : Three-photon absorption coefficient (cm^3/W^2)
    I0      : Peak intensity at focus (W/cm^2)
    Leff    : Effective sample thickness (cm)
    z_R     : Rayleigh range (m)
    progress_cb : optional callable(points_done, total_points), invoked
                  periodically while integrating across z so the caller
                  can display live progress. Calls are throttled to at
                  most ~20 updates per pass regardless of dataset size.
    """

    T = np.zeros_like(z, dtype=float)
    n_pts = len(z)
    update_every = max(1, n_pts // 20)

    for i, zz in enumerate(z):

        # Gaussian beam intensity at this scan position
        I_in = I0 / (1.0 + (zz / z_R) ** 2)

        def propagation(length, I):
            return -(
                alpha0
                + beta * I
                + ( alpha_s * Is ) / ( Is + I )
                + gamma * I ** 2
            ) * I

        sol = solve_ivp(
            propagation,
            [0, Leff],
            [I_in],
            method="RK45",
            rtol=1e-8,
            atol=1e-10,
        )

        I_out = sol.y[0, -1]

        T[i] = I_out / I_in

        if progress_cb is not None and ((i + 1) % update_every == 0 or i == n_pts - 1):
            progress_cb(i + 1, n_pts)

    # Normalize far from focus
    T /= T[0]

    return T
