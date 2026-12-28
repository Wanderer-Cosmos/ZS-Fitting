import base64, io, json
from pathlib import Path
import numpy as np
import pandas as pd
from scipy.optimize import least_squares
from zscan_models import ca_transmittance, oa_transmittance, normalise_transmission, r_squared

OA = ["α₀ (cm⁻¹)", "β (cm/W)", "αₛ (cm⁻¹)", "Iₛ (W/cm²)", "γ (cm³/W²)",
      "Rayleigh range (m)", "Peak intensity (W/cm²)", "Length (cm)"]
CA = ["Rayleigh range (m)", "Wavelength (nm)", "Peak intensity (W/cm²)", "Effective length (cm)"]

def predict(kind, values, z, normalized):
    if kind == "Closed aperture":
        phi, zr, wl, intensity, length = values
        if min(zr, wl, intensity, length) <= 0: raise ValueError("Physical inputs must be positive.")
        return ca_transmittance(z, phi, zr)
    a,b,s,Is,g,zr,I,L,z0 = values
    if min(Is,zr,I,L) <= 0 or min(a,s,g) < 0: raise ValueError("Check parameter bounds.")
    zz = z-z0
    if a == s == g == 0:
        den = 1+b*I*L/(1+(zz/zr)**2)
        if np.any(den <= 0): raise ValueError("Invalid transmission.")
        result = 1/den
    else:
        result = oa_transmittance(zz,a,b,s,Is,g,I,L,zr)
    return normalise_transmission(result) if normalized else result

def evaluate(session, values):
    z, t = np.array(session["z"]), np.array(session["t"])
    fit = predict(session["kind"], values, z, session["normalized"])
    if not np.all(np.isfinite(fit)): raise ValueError("Model produced non-finite values.")
    return {"fit": fit.tolist(), "r2": float(r_squared(t, fit)) if np.ptp(t) else None,
            "rmse": float(np.sqrt(np.mean((t-fit)**2)))}

def fit_scan(body):
    raw = base64.b64decode(body["data"])
    name = Path(body["filename"]).name
    df = pd.read_csv(io.BytesIO(raw)) if name.lower().endswith(".csv") else pd.read_excel(io.BytesIO(raw))
    if body.get("inspect"):
        ranges = []
        for i in range(len(df.columns)):
            col = pd.to_numeric(df.iloc[:,i], errors="coerce").dropna().to_numpy()
            col = col[np.isfinite(col)]
            ranges.append(float(np.ptp(col)) if len(col)>1 else 0)
        return {"columns": [str(c) for c in df.columns], "rows": len(df), "ranges":ranges}
    start, end, step = int(body.get("start",0)), int(body.get("end",len(df)-1)), int(body.get("step",1))
    if step < 1 or start < 0 or end < start: raise ValueError("Invalid row selection.")
    selected = df.iloc[start:end+1:step]
    z = pd.to_numeric(selected.iloc[:,int(body["zcol"])], errors="coerce").to_numpy()
    t = pd.to_numeric(selected.iloc[:,int(body["tcol"])], errors="coerce").to_numpy()
    mask = np.isfinite(z) & np.isfinite(t)
    z,t = z[mask],t[mask]
    if len(z)<5: raise ValueError("At least five numeric rows are required.")
    order = np.argsort(z)
    z,t = z[order],t[order]
    if body.get("center","mean") == "mean": z = z-z.mean()
    elif body.get("center") == "custom": z = z-float(body.get("custom",0))
    z = z*{"mm":1e-3,"µm":1e-6,"cm":1e-2,"m":1}[body["unit"]]
    normalized = bool(body.get("normalized",True))
    if normalized: t = normalise_transmission(t)
    if not np.all(np.isfinite(t)) or np.any(t<=0): raise ValueError("Invalid transmission.")
    extras=[]
    raw_x=pd.to_numeric(selected.iloc[:,int(body["zcol"])],errors="coerce").to_numpy()
    for column in body.get("ycols",[]):
        column=int(column)
        if column==int(body["tcol"]): continue
        raw_y=pd.to_numeric(selected.iloc[:,column],errors="coerce").to_numpy()
        valid_extra=np.isfinite(raw_x)&np.isfinite(raw_y)
        ex,ey=raw_x[valid_extra],raw_y[valid_extra]
        if len(ex)<2: continue
        order_extra=np.argsort(ex);ex,ey=ex[order_extra],ey[order_extra]
        if body.get("center","mean")=="mean": ex=ex-np.mean(raw_x[np.isfinite(raw_x)])
        elif body.get("center")=="custom": ex=ex-float(body.get("custom",0))
        ex=ex*{"mm":1e-3,"µm":1e-6,"cm":1e-2,"m":1}[body["unit"]]
        if normalized: ey=normalise_transmission(ey)
        extras.append({"name":str(df.columns[column]),"z":ex.tolist(),"t":ey.tolist()})
    kind = body["kind"]
    values = list(map(float,body["values"]))
    if kind == "Closed aperture":
        labels = ["Phase (rad)"] + CA
        values = [float(body.get("phase",0.1))] + values
        free = [0] + ([1] if body.get("fit_zr") else [])
    else:
        labels = OA + ["Focus z (m)"]
        values += [float(z[np.argmin(t)]) if body.get("fit_focus",True) else 0.0]
        free = list(map(int,body.get("free",[1,5])))
        if body.get("fit_focus",True): free.append(8)
    if not free: raise ValueError("Select a parameter to fit.")
    def unpack(p):
        v = values.copy()
        for i,x in zip(free,p): v[i] = float(x)
        return v
    low = []
    for i in free:
        if kind == "Closed aperture": low.append(1e-12 if i == 1 else -np.inf)
        else: low.append(float(z.min()) if i == 8 else -np.inf if i == 1 else 1e-12 if i in (3,5) else 0)
    high = [float(z.max()) if kind != "Closed aperture" and i == 8 else np.inf for i in free]
    result = least_squares(lambda p: predict(kind,unpack(p),z,normalized)-t,
                           [values[i] for i in free], bounds=(low,high), x_scale="jac", max_nfev=150)
    values = unpack(result.x)
    session = {"format":1,"kind":kind,"z":z.tolist(),"t":t.tolist(),"normalized":normalized,
               "web_values":values,"web_labels":labels,"filename":name,"extra_series":extras}
    return {"session":session, **evaluate(session,values)}

def web_session(session):
    if "web_values" in session:
        return session
    if session.get("format") != 1:
        raise ValueError("Unsupported session format.")
    if session["kind"] == "Closed aperture":
        values = [session["fitted_values"][0], *session["values"]]
        if len(session["fitted_values"]) > 1:
            values[1] = session["fitted_values"][1]
        labels = ["Phase (rad)"] + CA
    else:
        values = [*session["values"], 0.0]
        labels = session["all_parameter_names"] + ["Focus z (m)"]
        for name,value in zip(session["parameter_names"],session["fitted_values"]):
            if name in labels: values[labels.index(name)] = value
    return dict(session, web_values=values, web_labels=labels)

