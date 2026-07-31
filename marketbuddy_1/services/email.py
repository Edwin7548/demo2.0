"""
Email Service - Notifications and email sending logic
"""

def send_notification_email(recipient_email, subject, body):
    """Send an email notification (mock/SMTP interface)"""
    print(f"[EMAIL SERVICE] Sending email to {recipient_email}")
    print(f"[EMAIL SERVICE] Subject: {subject}")
    print(f"[EMAIL SERVICE] Body: {body}")
    return True
