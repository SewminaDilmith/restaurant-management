import { Router } from "express";
import { OAuth2Client } from "google-auth-library";
import { clearSessionCookie, requireAuth, setSessionCookie } from "../auth.js";
import { config } from "../config.js";
import { prisma } from "../db.js";

const googleClient = new OAuth2Client(config.googleClientId);

export const authRouter = Router();

// The React app asks for the Google Client ID here, so it's only set in one place (.env).
authRouter.get("/config", (_req, res) => {
  res.json({ googleClientId: config.googleClientId });
});

// The browser sends the ID token it got from Google. We check it, then find the staff member.
authRouter.post("/google", async (req, res) => {
  const idToken = req.body?.credential;
  if (typeof idToken !== "string") {
    res.status(400).json({ error: "Missing Google credential" });
    return;
  }

  let email: string | undefined;
  let name: string | undefined;
  try {
    const ticket = await googleClient.verifyIdToken({
      idToken,
      audience: config.googleClientId,
    });
    const payload = ticket.getPayload();
    if (payload?.email_verified) {
      email = payload.email?.toLowerCase();
      name = payload.name;
    }
  } catch {
    res.status(401).json({ error: "Google sign-in could not be verified" });
    return;
  }

  if (!email) {
    res.status(401).json({ error: "Your Google email is not verified" });
    return;
  }

  const staff = await prisma.staff.findUnique({ where: { email } });
  if (!staff || !staff.active) {
    res.status(403).json({ error: `${email} is not on the staff list. Ask an admin to add you.` });
    return;
  }

  // Save their Google name the first time they log in.
  const updated = staff.name
    ? staff
    : await prisma.staff.update({ where: { id: staff.id }, data: { name } });

  setSessionCookie(res, updated.id);
  res.json(updated);
});

authRouter.post("/logout", (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

// "Who am I?" - the React app calls this on load to see if someone is logged in.
authRouter.get("/me", requireAuth, (req, res) => {
  res.json(req.staff);
});
