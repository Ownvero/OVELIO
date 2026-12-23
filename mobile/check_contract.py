"""Offline drift check for the two native clients. No credentials, network or SDK required."""

from pathlib import Path
import re
import xml.etree.ElementTree as ET


mobile = Path(__file__).resolve().parent
root = mobile.parent
ios = mobile / "ios" / "Ownvero-CRM"
android = mobile / "android" / "app" / "src" / "main"
kotlin = android / "java" / "com" / "ownvero" / "crm"
api = (ios / "API.swift").read_text()
console = (kotlin / "Console.kt").read_text()


def require(text, *fragments):
    for fragment in fragments:
        if fragment not in text:
            raise SystemExit(f"Check the mobile contract. Missing {fragment!r}")


server = root / "src" / "server"
auth = (server / "auth.ts").read_text()
require(auth, "'ownvero_crm_session'", "randomBytes(32).toString('base64url')", "httpOnly: true", "role: user.role")
require((root / "src/app/api/auth/login/route.ts").read_text(), "assertOrigin(request)", "signIn(email, password)")
require((root / "src/app/api/auth/logout/route.ts").read_text(), "assertOrigin(request)", "signOut()")
require((server / "crm" / "my-work.ts").read_text(), r"/^crm\/my-work$/", "'analyst'", "LIMIT 25", "LIMIT 8")
require((server / "crm" / "tasks.ts").read_text(), r"/^sales\/tasks\/([0-9a-f-]{36})\/complete$/", "completeTask(")
for source in [api, console]:
    require(source, "/api/auth/login", "/api/auth/logout", "/api/console/crm/my-work",
            "/api/console/sales/tasks/", "/complete", "ownvero_crm_session", "Origin", "admin", "marketer")
    for field in ["priorities", "upcoming", "tasksToday", "tasksOverdue", "openDeals", "unreadThreads"]:
        require(source, field)
        require((root / "src/contracts/crm.ts").read_text(), field + ":")
require(api, "completionHandler(nil)", "config.httpCookieStorage = nil", '== "https"', "cookie.isSecure")
require(console, "instanceFollowRedirects = false", 'equals("https"', '"secure" !in attributes')
manifest = ET.parse(android / "AndroidManifest.xml")
prefix = "{http://schemas.android.com/apk/res/android}"
app = manifest.find("application")
for attribute in ["allowBackup", "usesCleartextTraffic"]:
    if app.get(prefix + attribute) != "false":
        raise SystemExit(f"Android guard missing for {attribute}")
require((kotlin / "MainActivity.kt").read_text(), "FLAG_SECURE", "isSaveEnabled = false")
project = (mobile / "ios/Ownvero-CRM.xcodeproj/project.pbxproj").read_text()
for source in ios.glob("*.swift"):
    require(project, f"path = {source.name};")
defined = set(re.findall(r"^\s*([0-9A-F]{24})\s*=", project, re.M))
if defined != set(re.findall(r"\b[0-9A-F]{24}\b", project)):
    raise SystemExit("Unresolved Xcode project reference")
print("G12 static checks passed for API paths, session names, fields, transport guards and project references.")
