package expo.modules.smssender

import android.Manifest
import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.telephony.SmsManager
import android.telephony.SubscriptionManager
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.atomic.AtomicInteger

/**
 * Silent SMS for offline SOS. Plain SMS goes over the cellular voice/SMS channel, so it needs
 * NO mobile data and NO internet. One message per recipient (never a group MMS, which needs data).
 *
 * send(to, body) resolves with { status: "sent" } only after the radio reports the message was
 * handed to the network (RESULT_OK). Otherwise it rejects with a readable reason, so the app can
 * tell the traveller "no SIM / no service / airplane mode" instead of failing silently.
 */
class SmsSenderModule : Module() {
  private val counter = AtomicInteger(0)

  private val ctx: Context
    get() = appContext.reactContext ?: throw IllegalStateException("No Android context")

  private fun smsManager(subId: Int?): SmsManager {
    val id = subId ?: SubscriptionManager.getDefaultSmsSubscriptionId()
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val base = ctx.getSystemService(SmsManager::class.java)
      if (id != SubscriptionManager.INVALID_SUBSCRIPTION_ID) base.createForSubscriptionId(id) else base
    } else {
      @Suppress("DEPRECATION")
      if (id != SubscriptionManager.INVALID_SUBSCRIPTION_ID) SmsManager.getSmsManagerForSubscriptionId(id)
      else SmsManager.getDefault()
    }
  }

  private fun reason(code: Int): String = when (code) {
    SmsManager.RESULT_ERROR_GENERIC_FAILURE -> "generic_failure"   // often: no balance / blocked by carrier
    SmsManager.RESULT_ERROR_NO_SERVICE -> "no_service"             // no signal
    SmsManager.RESULT_ERROR_NULL_PDU -> "null_pdu"
    SmsManager.RESULT_ERROR_RADIO_OFF -> "radio_off"               // airplane mode
    else -> "error_$code"
  }

  override fun definition() = ModuleDefinition {
    Name("SmsSender")

    // true when the phone has a SIM that can send SMS (no SIM => composer would also never send)
    Function("canSendSms") {
      ctx.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY) &&
        ctx.checkSelfPermission(Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED
    }

    AsyncFunction("send") { to: String, body: String, promise: Promise ->
      try {
        if (ctx.checkSelfPermission(Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED) {
          promise.reject("E_NO_PERMISSION", "SEND_SMS permission not granted", null); return@AsyncFunction
        }
        val sms = smsManager(null)
        val parts = sms.divideMessage(body)
        val action = "expo.modules.smssender.SENT." + counter.incrementAndGet() + "." + System.nanoTime()
        var remaining = parts.size
        var failure: String? = null
        var done = false
        val handler = Handler(Looper.getMainLooper())

        lateinit var receiver: BroadcastReceiver
        fun finish() {
          if (done) return
          done = true
          try { ctx.unregisterReceiver(receiver) } catch (_: Exception) {}
          if (failure == null) promise.resolve(mapOf("status" to "sent"))
          else promise.reject("E_SMS_" + failure!!.uppercase(), failure, null)
        }
        receiver = object : BroadcastReceiver() {
          override fun onReceive(c: Context?, i: Intent?) {
            if (resultCode != Activity.RESULT_OK && failure == null) failure = reason(resultCode)
            remaining -= 1
            if (remaining <= 0) finish()
          }
        }
        val filter = IntentFilter(action)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          ctx.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
          @Suppress("UnspecifiedRegisterReceiverFlag")
          ctx.registerReceiver(receiver, filter)
        }
        // If the radio never answers, do not hang the SOS queue: report "unconfirmed".
        handler.postDelayed({
          if (!done) { failure = "timeout"; finish() }
        }, 25_000)

        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_ONE_SHOT
        val sentIntents = ArrayList<PendingIntent>()
        for (idx in parts.indices) {
          val intent = Intent(action).setPackage(ctx.packageName)
          sentIntents.add(PendingIntent.getBroadcast(ctx, counter.incrementAndGet(), intent, flags))
        }
        if (parts.size > 1) sms.sendMultipartTextMessage(to, null, parts, sentIntents, null)
        else sms.sendTextMessage(to, null, body, sentIntents[0], null)
      } catch (e: SecurityException) {
        promise.reject("E_NO_PERMISSION", e.message, e)
      } catch (e: Exception) {
        promise.reject("E_SMS_FAILED", e.message, e)
      }
    }
  }
}
