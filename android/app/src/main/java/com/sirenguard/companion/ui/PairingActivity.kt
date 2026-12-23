package com.sirenguard.companion.ui

import android.os.Bundle
import android.view.View
import android.view.inputmethod.EditorInfo
import androidx.appcompat.app.AppCompatActivity
import androidx.core.widget.doAfterTextChanged
import com.google.android.material.button.MaterialButton
import com.google.android.material.card.MaterialCardView
import com.google.android.material.progressindicator.LinearProgressIndicator
import com.google.android.material.textfield.TextInputEditText
import com.google.android.material.textfield.TextInputLayout
import com.sirenguard.companion.R
import com.sirenguard.companion.detection.MonitorService
import com.sirenguard.companion.pairing.PairingClient
import com.sirenguard.companion.snapshot.PairingSession
import com.sirenguard.companion.snapshot.SnapshotStore
import android.content.Intent

/** Pair screen: Mac IP/hostname, optional port (default 45118) and code. */
class PairingActivity : AppCompatActivity() {

    private lateinit var store: SnapshotStore
    private lateinit var hostLayout: TextInputLayout
    private lateinit var portLayout: TextInputLayout
    private lateinit var codeLayout: TextInputLayout
    private lateinit var hostInput: TextInputEditText
    private lateinit var portInput: TextInputEditText
    private lateinit var codeInput: TextInputEditText
    private lateinit var pairButton: MaterialButton
    private lateinit var pairProgress: LinearProgressIndicator
    private lateinit var pairErrorBanner: MaterialCardView
    private lateinit var pairErrorText: android.widget.TextView
    private lateinit var pairStatusText: android.widget.TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        UiSupport.setupEdgeToEdge(this)
        store = SnapshotStore(this)
        setContentView(R.layout.activity_pairing)
        UiSupport.applySystemBarInsets(findViewById(R.id.pairingRoot))

        hostLayout = findViewById(R.id.hostLayout)
        portLayout = findViewById(R.id.portLayout)
        codeLayout = findViewById(R.id.codeLayout)
        hostInput = findViewById(R.id.hostInput)
        portInput = findViewById(R.id.portInput)
        codeInput = findViewById(R.id.codeInput)
        pairButton = findViewById(R.id.pairButton)
        pairProgress = findViewById(R.id.pairProgress)
        pairErrorBanner = findViewById(R.id.pairErrorBanner)
        pairErrorText = findViewById(R.id.pairErrorText)
        pairStatusText = findViewById(R.id.pairStatusText)

        portInput.setText(PairingSession.DEFAULT_PORT.toString())
        pairButton.setOnClickListener { pair() }
        codeInput.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_DONE) {
                pair()
                true
            } else {
                false
            }
        }

        hostInput.doAfterTextChanged { hostLayout.error = null; hideError() }
        portInput.doAfterTextChanged { portLayout.error = null; hideError() }
        codeInput.doAfterTextChanged { codeLayout.error = null; hideError() }
    }

    override fun onResume() {
        super.onResume()
        val session = store.readSession()
        if (session != null) {
            pairStatusText.visibility = View.VISIBLE
            pairStatusText.text = "Last synced: ${session.lastSyncedAt ?: "never"}" +
                (session.lastError?.let { "\nLast error: $it" } ?: "")
        } else {
            pairStatusText.visibility = View.GONE
        }
    }

    private fun pair() {
        hostLayout.error = null
        portLayout.error = null
        codeLayout.error = null
        hideError()

        val host = hostInput.text.toString().trim()
        val port = portInput.text.toString().trim().toIntOrNull() ?: PairingSession.DEFAULT_PORT
        val code = codeInput.text.toString().trim()

        if (host.isEmpty()) {
            hostLayout.error = "Enter the Mac's IP address or hostname."
            hostInput.requestFocus()
            return
        }
        if (port !in 1..65535) {
            portLayout.error = "Port must be between 1 and 65535."
            portInput.requestFocus()
            return
        }
        if (code.isEmpty()) {
            codeLayout.error = "Enter the pairing code shown in Siren Guard settings."
            codeInput.requestFocus()
            return
        }

        setLoading(true)
        Thread {
            val result = PairingClient().pullAndPersist(store, host, port, code)
            runOnUiThread {
                if (isFinishing) return@runOnUiThread
                setLoading(false)
                if (result.success && result.snapshot != null) {
                    pairStatusText.visibility = View.VISIBLE
                    pairStatusText.text = "Paired. Last synced: ${result.snapshot.syncedAt}"
                    MonitorService.start(this)
                    startActivity(Intent(this, StatusActivity::class.java))
                    finish()
                } else {
                    showError(result.error ?: "Pairing failed. Check the host, port and code.")
                }
            }
        }.start()
    }

    private fun setLoading(loading: Boolean) {
        pairButton.isEnabled = !loading
        pairButton.text = if (loading) "Pairing…" else "Pair"
        pairProgress.visibility = if (loading) View.VISIBLE else View.GONE
        hostInput.isEnabled = !loading
        portInput.isEnabled = !loading
        codeInput.isEnabled = !loading
    }

    private fun showError(message: String) {
        pairErrorText.text = message
        pairErrorBanner.visibility = View.VISIBLE
    }

    private fun hideError() {
        pairErrorBanner.visibility = View.GONE
        pairErrorText.text = ""
    }
}
