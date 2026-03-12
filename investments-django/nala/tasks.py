import smtplib
import logging
from datetime import date
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

from dateutil.relativedelta import relativedelta
from huey import crontab
from huey.contrib.djhuey import db_periodic_task
from django.conf import settings

logger = logging.getLogger(__name__)


@db_periodic_task(crontab(hour="8", minute="0"))
def notify_expiring_savings_accounts():
    """Runs daily at 08:00. Sends an email for every savings account expiring today."""
    from nala.models import (
        SavingsAccount,
    )  # deferred to avoid circular import at startup

    today = date.today()
    accounts = SavingsAccount.objects.select_related("user").all()

    for sa in accounts:
        end_date = sa.start_date + relativedelta(months=sa.duration_months)
        if end_date != today:
            continue

        recipient = None
        if sa.user and sa.user.email:
            recipient = sa.user.email
        elif getattr(settings, "NOTIFICATION_EMAIL", ""):
            recipient = settings.NOTIFICATION_EMAIL

        if not recipient:
            logger.warning(
                "Savings account '%s' (id=%s) expires today but no recipient email configured.",
                sa.name,
                sa.id,
            )
            continue

        _send_expiry_email(sa, end_date, recipient)


def _send_expiry_email(sa, end_date, recipient):
    smtp_server = getattr(settings, "SMTP_SERVER", "")
    smtp_port = getattr(settings, "SMTP_PORT", 587)
    smtp_username = getattr(settings, "SMTP_USERNAME", "")
    smtp_password = getattr(settings, "SMTP_PASSWORD", "")

    if not smtp_server or not smtp_username or not smtp_password:
        logger.error(
            "SMTP settings not configured. Cannot send expiry email for '%s'.", sa.name
        )
        return

    from decimal import Decimal

    yearly_rate = sa.yearly_interest_percentage
    duration_years = Decimal(str(sa.duration_months)) / Decimal("12")
    interest_gross = sa.amount * yearly_rate * duration_years
    tax = interest_gross * Decimal(str(sa.tax_percentage))
    interest_net = interest_gross - tax
    total_net = sa.amount + interest_net

    interest_pct = float(yearly_rate) * 100

    first_name = sa.user.first_name if sa.user and sa.user.first_name else None
    greeting = f"Hi {first_name}," if first_name else "Hi,"

    subject = f"🎉 One of your savings account has matured!"
    html = f"""<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#f4f6f9;font-family:'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f9;padding:40px 0;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">

        <!-- Header -->
        <tr>
          <td style="background:linear-gradient(135deg,#1a1a2e 0%,#16213e 60%,#0f3460 100%);padding:24px 40px;text-align:center;">
            <div style="font-size:32px;margin-bottom:8px;">🎉</div>
            <h1 style="margin:0;color:#ffffff;font-size:18px;font-weight:700;letter-spacing:-0.3px;">Savings account matured!</h1>
            <p style="margin:6px 0 0;color:#a0aec0;font-size:13px;">{end_date.strftime("%B %d, %Y")}</p>
          </td>
        </tr>

        <!-- Body -->
        <tr>
          <td style="padding:36px 40px 24px;">
            <p style="margin:0 0 24px;color:#2d3748;font-size:16px;line-height:1.6;">{greeting}<br><br>
            Great news — your savings account <strong>{sa.name}</strong> has reached its maturity date today. Here's a full summary:</p>

            <!-- Account info pills -->
            <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:28px;">
              <tr>
                <td style="padding:4px 4px 4px 0;width:33%;">
                  <div style="background:#f7fafc;border-radius:8px;padding:14px 16px;text-align:center;">
                    <div style="color:#718096;font-size:11px;text-transform:uppercase;letter-spacing:0.8px;margin-bottom:4px;">Platform</div>
                    <div style="color:#1a202c;font-size:15px;font-weight:600;">{sa.trading_platform.name if sa.trading_platform else '—'}</div>
                  </div>
                </td>
                <td style="padding:4px 4px;width:33%;">
                  <div style="background:#f7fafc;border-radius:8px;padding:14px 16px;text-align:center;">
                    <div style="color:#718096;font-size:11px;text-transform:uppercase;letter-spacing:0.8px;margin-bottom:4px;">Duration</div>
                    <div style="color:#1a202c;font-size:15px;font-weight:600;">{sa.duration_months} months</div>
                  </div>
                </td>
                <td style="padding:4px 0 4px 4px;width:33%;">
                  <div style="background:#f7fafc;border-radius:8px;padding:14px 16px;text-align:center;">
                    <div style="color:#718096;font-size:11px;text-transform:uppercase;letter-spacing:0.8px;margin-bottom:4px;">Interest rate</div>
                    <div style="color:#1a202c;font-size:15px;font-weight:600;">{interest_pct:.2f}% / year</div>
                  </div>
                </td>
              </tr>
            </table>

            <!-- Financials breakdown -->
            <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;margin-bottom:28px;">
              <tr style="background:#f7fafc;">
                <td style="padding:12px 16px;color:#718096;font-size:13px;">Deposited</td>
                <td style="padding:12px 16px;color:#2d3748;font-size:13px;font-weight:600;text-align:right;">€ {sa.amount:,.2f}</td>
              </tr>
              <tr>
                <td style="padding:12px 16px;color:#718096;font-size:13px;border-top:1px solid #e2e8f0;">Gross interest</td>
                <td style="padding:12px 16px;color:#38a169;font-size:13px;font-weight:600;text-align:right;border-top:1px solid #e2e8f0;">+ € {float(interest_gross):,.2f}</td>
              </tr>
              <tr style="background:#f7fafc;">
                <td style="padding:12px 16px;color:#718096;font-size:13px;border-top:1px solid #e2e8f0;">Tax ({float(sa.tax_percentage)*100:.0f}%)</td>
                <td style="padding:12px 16px;color:#e53e3e;font-size:13px;font-weight:600;text-align:right;border-top:1px solid #e2e8f0;">− € {float(tax):,.2f}</td>
              </tr>
              <tr>
                <td style="padding:12px 16px;color:#718096;font-size:13px;border-top:1px solid #e2e8f0;">Net interest</td>
                <td style="padding:12px 16px;color:#38a169;font-size:13px;font-weight:600;text-align:right;border-top:1px solid #e2e8f0;">+ € {float(interest_net):,.2f}</td>
              </tr>
              <tr style="background:linear-gradient(90deg,#ebf8f0,#f0fff4);">
                <td style="padding:16px;color:#1a202c;font-size:15px;font-weight:700;border-top:2px solid #c6f6d5;">✅ Total payout</td>
                <td style="padding:16px;color:#276749;font-size:18px;font-weight:800;text-align:right;border-top:2px solid #c6f6d5;">€ {float(total_net):,.2f}</td>
              </tr>
            </table>

            <p style="margin:0;color:#718096;font-size:14px;line-height:1.6;">Time to decide what to do next with your money! 🚀</p>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="background:#f7fafc;border-top:1px solid #e2e8f0;padding:20px 40px;text-align:center;">
            <p style="margin:0;color:#a0aec0;font-size:12px;">Investments Tracker &nbsp;·&nbsp; automated notification</p>
          </td>
        </tr>

      </table>
    </td></tr>
  </table>
</body>
</html>"""

    msg = MIMEMultipart("alternative")
    msg["From"] = smtp_username
    msg["To"] = recipient
    msg["Subject"] = subject
    msg.attach(MIMEText(html, "html"))

    try:
        with smtplib.SMTP(smtp_server, smtp_port) as server:
            server.ehlo()
            server.starttls()
            server.login(smtp_username, smtp_password)
            server.sendmail(smtp_username, recipient, msg.as_string())
        logger.info(
            "Expiry email sent for savings account '%s' to %s.", sa.name, recipient
        )
    except Exception:
        logger.exception(
            "Failed to send expiry email for savings account '%s'.", sa.name
        )
