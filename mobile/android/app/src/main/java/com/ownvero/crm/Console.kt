package com.ownvero.crm

import java.net.URI
import java.net.URL
import java.util.UUID
import javax.net.ssl.HttpsURLConnection
import org.json.JSONArray
import org.json.JSONObject

internal class ConsoleFailure(val description: String, val expired: Boolean = false) : Exception()

internal data class WorkItem(
    val id: UUID, val title: String, val contact: String, val deal: String, val due: String, val overdue: Boolean
)

internal data class Work(
    val name: String, val today: Int, val overdue: Int, val deals: Int, val unread: Int?,
    val priorities: List<WorkItem>, val upcoming: List<WorkItem>
)

// One instance for one origin and account. Called only from the activity's serial executor.
internal class Console(address: String) {
    val origin: String
    private var token: String? = null
    private var userId: String? = null
    var canComplete = false
        private set

    init {
        val uri = runCatching { URI(address.trim()) }.getOrNull()
        if (uri == null || !uri.scheme.equals("https", ignoreCase = true) || uri.host.isNullOrEmpty() ||
            uri.userInfo != null || uri.query != null || uri.fragment != null || uri.rawPath !in listOf("", "/") ||
            !Regex("[a-z0-9][a-z0-9.-]*").matches(uri.host.lowercase()) ||
            (uri.port != -1 && uri.port !in 1..65535)) {
            throw ConsoleFailure("Enter an HTTPS workspace address without a path, user or query.")
        }
        val port = if (uri.port == -1 || uri.port == 443) "" else ":${uri.port}"
        origin = "https://${uri.host.lowercase()}$port"
    }

    private fun request(path: String, body: JSONObject? = null): JSONObject {
        val login = path == "/api/auth/login"
        if (!login && token == null) throw ConsoleFailure("Sign in again.", true)
        val connection = URL(origin + path).openConnection() as HttpsURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 15000
            connection.readTimeout = 20000
            connection.useCaches = false
            connection.setRequestProperty("Origin", origin)
            connection.setRequestProperty("Accept", "application/json")
            token?.let { connection.setRequestProperty("Cookie", "ownvero_crm_session=$it") }
            if (body != null) {
                val bytes = body.toString().toByteArray(Charsets.UTF_8)
                connection.requestMethod = "POST"
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.setFixedLengthStreamingMode(bytes.size)
                connection.outputStream.use { it.write(bytes) }
            }
            when (connection.responseCode) {
                200 -> Unit
                401 -> throw ConsoleFailure(if (login) "Check your email and password." else "Session expired. Sign in again.", true)
                403 -> throw ConsoleFailure("Access denied. Check the workspace and your permissions.")
                429 -> throw ConsoleFailure("Too many requests. Wait before trying again.")
                else -> throw ConsoleFailure("Server response not confirmed. Check the workspace.")
            }
            if (login) {
                val fields = connection.headerFields.filterKeys { it.equals("Set-Cookie", ignoreCase = true) }.values.flatten()
                val cookie = fields.firstOrNull { it.startsWith("ownvero_crm_session=") }
                    ?: throw ConsoleFailure("Missing session cookie.")
                val attributes = cookie.split(';').drop(1).map { it.trim().lowercase() }
                val value = cookie.substringBefore(';').substringAfter('=')
                if ("secure" !in attributes || "httponly" !in attributes || !Regex("[A-Za-z0-9_-]{43}").matches(value)) {
                    throw ConsoleFailure("The workspace did not return a secure session.")
                }
                token = value
            }
            return connection.inputStream.bufferedReader(Charsets.UTF_8).use { JSONObject(it.readText()) }
        } finally {
            connection.disconnect()
        }
    }

    fun login(email: String, password: String) {
        val user = request("/api/auth/login", JSONObject().put("email", email.trim()).put("password", password))
        userId = user.getString("id")
        canComplete = user.getString("role") in setOf("admin", "marketer")
    }

    fun logout() {
        try {
            request("/api/auth/logout", JSONObject())
        } finally {
            token = null
            userId = null
            canComplete = false
        }
    }

    private fun tasks(rows: JSONArray) = List(rows.length()) { index ->
        val row = rows.getJSONObject(index)
        WorkItem(UUID.fromString(row.getString("id")), row.getString("title"), row.optString("contactName"),
            row.optString("dealName"), row.optString("dueAt"), row.getBoolean("overdue"))
    }

    fun work(): Work {
        val data = request("/api/console/crm/my-work")
        val user = data.getJSONObject("user")
        if (user.getString("id") != userId) throw ConsoleFailure("Session changed. Sign in again.", true)
        val kpis = data.getJSONObject("kpis")
        return Work(user.getString("name"), kpis.getInt("tasksToday"), kpis.getInt("tasksOverdue"),
            kpis.getInt("openDeals"), if (kpis.isNull("unreadThreads")) null else kpis.getInt("unreadThreads"),
            tasks(data.getJSONArray("priorities")), tasks(data.getJSONArray("upcoming")))
    }

    fun complete(item: WorkItem) {
        if (!canComplete) throw ConsoleFailure("This role cannot complete tasks.")
        val task = request("/api/console/sales/tasks/${item.id}/complete", JSONObject())
        if (task.getString("id") != item.id.toString() || task.getString("status") != "done") {
            throw ConsoleFailure("Completion not confirmed. Refresh before trying again.")
        }
    }
}
