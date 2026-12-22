package com.ownvero.ovelio

import android.app.Activity
import android.app.AlertDialog
import android.graphics.Color
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import java.net.CookieHandler
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.concurrent.Executors

class MainActivity : Activity() {
    private val io = Executors.newSingleThreadExecutor()
    private lateinit var body: LinearLayout
    private lateinit var scroll: ScrollView
    private var server: Console? = null
    private var address = ""
    private var email = ""
    private var busy = false
    private var shown = false
    private var confirmation: AlertDialog? = null
    private var notice = ""

    private fun dp(n: Int) = (n * resources.displayMetrics.density).toInt()

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        CookieHandler.setDefault(null)
        body = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(20), dp(20), dp(36))
            importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
        }
        scroll = ScrollView(this).apply {
            addView(body)
            if (Build.VERSION.SDK_INT >= 30) {
                setOnApplyWindowInsetsListener { view, insets ->
                    val frame = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                    view.setPadding(frame.left, frame.top, frame.right, frame.bottom)
                    insets
                }
            } else fitsSystemWindows = true
        }
        setContentView(scroll)
    }

    override fun onStart() {
        super.onStart()
        shown = true
        if (busy) loading() else if (server != null) refresh() else render()
    }

    override fun onStop() {
        shown = false
        confirmation?.dismiss()
        body.removeAllViews()
        super.onStop()
    }

    override fun onDestroy() {
        io.shutdownNow()
        server = null
        super.onDestroy()
    }

    private fun label(value: String, size: Float = 16f, heading: Boolean = false) {
        body.addView(TextView(this).apply {
            text = value
            textSize = size
            setTextColor(Color.rgb(25, 42, 67))
            setPadding(0, dp(if (heading) 20 else 5), 0, dp(4))
            if (heading) {
                setTypeface(null, Typeface.BOLD)
                if (Build.VERSION.SDK_INT >= 28) isAccessibilityHeading = true
            }
        })
    }

    private fun button(title: String, action: () -> Unit) {
        body.addView(Button(this).apply {
            text = title
            isAllCaps = false
            setOnClickListener { if (!busy) action() }
        })
    }

    private fun field(hintText: String, initial: String, variation: Int) = EditText(this).apply {
        isSaveEnabled = false
        hint = hintText
        inputType = InputType.TYPE_CLASS_TEXT or variation or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        setSingleLine()
        setText(initial)
        body.addView(this)
    }

    private fun loginForm() {
        label("Check the address before entering your local Ownvero CRM credentials. Use only a trusted HTTPS workspace.")
        val host = field("https://workspace.example", address, InputType.TYPE_TEXT_VARIATION_URI)
        val username = field("Email", email, InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS)
        val secret = field("Password", "", InputType.TYPE_TEXT_VARIATION_PASSWORD)
        button("Sign in") {
            address = host.text.toString().trim()
            email = username.text.toString().trim()
            val password = secret.text.toString()
            secret.text.clear()
            if (address.isEmpty() || email.isEmpty() || password.isEmpty()) {
                notice = "Enter a workspace, email and password."
                render()
            } else {
                val target = address
                val identity = email
                execute {
                    val console = Console(target)
                    console.login(identity, password)
                    console
                }
            }
        }
    }

    private fun loading() {
        body.removeAllViews()
        label("Connecting…")
        body.addView(ProgressBar(this))
    }

    private fun refresh() {
        val current = server ?: return
        execute { current }
    }

    // Never retry a write on transport failure. A fresh read is required before another action.
    private fun execute(signingOut: Boolean = false, action: () -> Console?) {
        if (busy) return
        busy = true
        notice = ""
        loading()
        val previous = server
        io.execute {
            var active = previous
            var work: Work? = null
            var message = ""
            try {
                active = action()
                work = active?.work()
            } catch (error: Exception) {
                if (error is ConsoleFailure && error.expired) active = null
                message = if (signingOut) "Signed out here. Server sign-out could not be confirmed."
                else (error as? ConsoleFailure)?.description ?: "Could not confirm the response. Check your connection and refresh."
            }
            runOnUiThread {
                if (!isDestroyed && !isFinishing) {
                    server = if (signingOut) null else active
                    busy = false
                    notice = message
                    if (shown) render(work)
                }
            }
        }
    }

    private fun render(work: Work? = null) {
        body.removeAllViews()
        scroll.scrollTo(0, 0)
        val current = server
        label(if (current == null) "Ownvero CRM" else "My work", 30f, true)
        if (notice.isNotEmpty()) label(notice)
        if (current == null) {
            loginForm()
            return
        }
        label(current.origin, 14f)
        button("Refresh") { refresh() }
        button("Sign out") {
            address = ""
            email = ""
            execute(signingOut = true) { current.logout(); null }
        }
        if (work == null) return
        label(work.name, 22f, true)
        label("${work.overdue} overdue · ${work.today} due later today")
        label("${work.deals} open deals")
        work.unread?.let { label("$it unread conversations") }
        tasks("Due through today · first 25", work.priorities, current)
        tasks("Next seven days · first 8", work.upcoming, current)
    }

    private fun tasks(title: String, items: List<WorkItem>, current: Console) {
        label(title, 20f, true)
        if (items.isEmpty()) label("No tasks due")
        val formatter = DateTimeFormatter.ofLocalizedDateTime(FormatStyle.SHORT).withZone(ZoneId.systemDefault())
        items.forEach { item ->
            label(item.title, 17f, true)
            val context = listOf(item.contact, item.deal).filter { it.isNotBlank() }.joinToString(" · ")
            if (context.isNotEmpty()) label(context)
            val date = runCatching { formatter.format(Instant.parse(item.due)) }.getOrDefault(item.due)
            label((if (item.overdue) "Overdue · " else "") + date, 14f)
            if (current.canComplete) button("Mark complete") {
                confirmation = AlertDialog.Builder(this)
                    .setTitle("Complete task?")
                    .setMessage(item.title)
                    .setNegativeButton("Cancel", null)
                    .setPositiveButton("Complete") { _, _ ->
                        execute { current.complete(item); current }
                    }.show()
            }
        }
    }
}
