import { env } from "../config/env.js";
import { generateOpaqueToken } from "../utils/crypto.js";
import * as authService from "../services/authService.js";

function setAuthCookies(res, refreshToken) {
  res.cookie("apiwatch_refresh", refreshToken, {
    httpOnly: true,
    secure: env.auth.cookieSecure,
    sameSite: "lax",
    path: "/api/auth",
    maxAge: env.auth.refreshExpiresDays * 86400 * 1000,
  });
  res.cookie("apiwatch_csrf", generateOpaqueToken(16), {
    httpOnly: false,
    secure: env.auth.cookieSecure,
    sameSite: "lax",
    path: "/",
    maxAge: env.auth.refreshExpiresDays * 86400 * 1000,
  });
}

function clearAuthCookies(res) {
  res.clearCookie("apiwatch_refresh", { path: "/api/auth" });
  res.clearCookie("apiwatch_csrf", { path: "/" });
}

export async function register(req, res, next) {
  try {
    const result = await authService.register(req.body, {
      ipAddress: req.ip,
      userAgent: req.headers["user-agent"],
    });
    setAuthCookies(res, result.refreshToken);
    res.status(201).json({
      user: result.user,
      accessToken: result.accessToken,
      workspaces: result.workspaces,
    });
  } catch (err) {
    next(err);
  }
}

export async function login(req, res, next) {
  try {
    const result = await authService.login(req.body, {
      ipAddress: req.ip,
      userAgent: req.headers["user-agent"],
    });
    setAuthCookies(res, result.refreshToken);
    res.json({
      user: result.user,
      accessToken: result.accessToken,
      workspaces: result.workspaces,
    });
  } catch (err) {
    next(err);
  }
}

export async function refresh(req, res, next) {
  try {
    const rawToken = req.cookies?.apiwatch_refresh;
    const result = await authService.rotateRefreshToken(rawToken, {
      ipAddress: req.ip,
      userAgent: req.headers["user-agent"],
    });
    setAuthCookies(res, result.refreshToken);
    res.json({
      user: result.user,
      accessToken: result.accessToken,
      workspaces: result.workspaces,
    });
  } catch (err) {
    clearAuthCookies(res);
    next(err);
  }
}

export async function logout(req, res, next) {
  try {
    await authService.logout(req.cookies?.apiwatch_refresh);
    clearAuthCookies(res);
    res.json({ message: "Logged out successfully" });
  } catch (err) {
    next(err);
  }
}

export async function logoutAll(req, res, next) {
  try {
    await authService.logoutAll(req.user.id, {
      ipAddress: req.ip,
      userAgent: req.headers["user-agent"],
    });
    clearAuthCookies(res);
    res.json({ message: "Logged out from all devices" });
  } catch (err) {
    next(err);
  }
}

export async function forgotPassword(req, res, next) {
  try {
    const result = await authService.forgotPassword(req.body.email);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function resetPassword(req, res, next) {
  try {
    await authService.resetPassword(req.body.token, req.body.newPassword);
    res.json({ message: "Password has been reset successfully" });
  } catch (err) {
    next(err);
  }
}

export async function changePassword(req, res, next) {
  try {
    await authService.changePassword(
      req.user.id,
      req.body.currentPassword,
      req.body.newPassword,
      { ipAddress: req.ip, userAgent: req.headers["user-agent"] },
    );
    clearAuthCookies(res);
    res.json({ message: "Password updated successfully. Please log in again." });
  } catch (err) {
    next(err);
  }
}

export async function me(req, res, next) {
  try {
    const result = await authService.getProfile(req.user.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function updateProfile(req, res, next) {
  try {
    const user = await authService.updateProfile(req.user.id, req.body);
    res.json({ user });
  } catch (err) {
    next(err);
  }
}
