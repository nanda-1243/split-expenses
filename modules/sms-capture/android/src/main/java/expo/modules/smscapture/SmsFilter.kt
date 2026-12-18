package expo.modules.smscapture

/**
 * Which SMS are worth keeping. Mirrors src/features/smscapture/filter.ts (keep them in sync;
 * the JS side re-checks everything, so this is a first, cheap gate that keeps personal messages
 * out of the queue).
 *
 *  - Sender: an alphanumeric DLT header ("AX-HDFCBK", "VM-SBIUPI", "JD-ICICIT-S", "HDFCBK").
 *    Phone numbers (people) never pass.
 *  - Body: a rupee amount and debit/credit wording, and not an OTP.
 */
internal object SmsFilter {
  private val HEADER = Regex("^(?:[A-Z]{2}-)?[A-Z0-9]{5,9}(?:-[A-Z])?$")
  private val HAS_LETTER = Regex("[A-Z]")
  private val AMOUNT = Regex("(?i)(?:rs\\.?|inr|₹)\\s?[0-9]")
  private val MONEY_WORD = Regex("(?i)\\b(?:debited|credited|spent|withdrawn|paid|received|sent|deducted|refund(?:ed)?|reversed|deposited|purchase)\\b")
  private val OTP = Regex("(?i)\\botp\\b|one[\\s-]?time[\\s-]?pass(?:word|code)|verification code")

  fun isBankSender(address: String?): Boolean {
    val a = address?.trim()?.uppercase() ?: return false
    return HEADER.matches(a) && HAS_LETTER.containsMatchIn(a)
  }

  fun looksLikeTransaction(body: String?): Boolean {
    val b = body ?: return false
    return AMOUNT.containsMatchIn(b) && MONEY_WORD.containsMatchIn(b) && !OTP.containsMatchIn(b)
  }

  fun keep(address: String?, body: String?): Boolean = isBankSender(address) && looksLikeTransaction(body)
}
