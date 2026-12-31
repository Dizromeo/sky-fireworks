# SkyBurst AR — Live Camera Sky Fireworks

A mobile-first, zero-build static web app that turns your phone camera into a live AR fireworks display, ready to host on **GitHub Pages** (`https://<your-username>.github.io/<repo-name>/`).

## Features
- **Back Camera Mode:** Point at the sky and tap anywhere (or press the shell buttons: Peony, Willow, Burst, Saturn Ring, Crackle, or Finale) to launch realistic 3D-projected fireworks with synthesized launch & boom audio.
- **Front Camera (Selfie AR):** Uses on-device **MediaPipe Selfie Segmentation** to place fireworks cleanly **behind** you in the sky.
- **Sky-Only Lock & Ground Guard:** Combines your phone's 3D gyroscope pitch angle (`DeviceOrientationEvent`) with real-time visual sky segmentation so fireworks **only render in clear open sky** and automatically block when aimed at the ground, buildings, or indoor walls.
- **Demo Night Sky Mode:** Includes a built-in simulated night skyline (and front-cam silhouette preview) so you can test indoors or on a desktop without a camera.

## Deploy to GitHub Pages (Free HTTPS Subdomain)

Because mobile browsers require **HTTPS** for live camera (`getUserMedia`) and gyroscope sensors, GitHub Pages is ideal:

1. Create a new **public** repository on [GitHub](https://github.com/new) (for example, `sky-fireworks`).
2. Upload all files inside this `sky-fireworks` folder (`index.html`, `styles.css`, `README.md`, `js/`, and `assets/`) to the repository's `main` branch.
   - Easiest without Git installed: click **Add file → Upload files** on your new GitHub repo page, drag all files/folders from `sky-fireworks/` in, and click **Commit changes**.
3. Open your repository **Settings → Pages**.
4. Under **Build and deployment → Source**, choose **Deploy from a branch**.
5. Select branch **`main`** and folder **`/ (root)`**, then click **Save**.
6. Wait ~30–60 seconds and open your live HTTPS link on your phone:
   ```text
   https://<your-username>.github.io/sky-fireworks/
   ```

## Local Testing
Run any static server inside the `sky-fireworks/` directory:
```powershell
python -m http.server 8080
```
Then open `http://localhost:8080`.
