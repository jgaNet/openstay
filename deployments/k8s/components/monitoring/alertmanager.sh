#!/bin/sh
# Writes Alertmanager's configuration from the SMTP settings the API already sends with (ADR 211), which it reads from its
# environment (akoste-secrets, akoste-config); the password stays in its file, which Alertmanager reads itself.
set -eu
: "${SMTP_HOST:?SMTP_HOST is required: the alerts are sent through the API's SMTP server}"
: "${SMTP_USER:?}" "${MAIL_FROM:?}" "${ALERT_EMAIL:?ALERT_EMAIL is required: the address the alerts are sent to}"
cat > /config/alertmanager.yml <<YAML
global:
  smtp_smarthost: '${SMTP_HOST}:${SMTP_PORT:-465}'
  smtp_from: '${MAIL_FROM}'
  smtp_auth_username: '${SMTP_USER}'
  smtp_auth_password_file: /secrets/smtp-password
  smtp_require_tls: true
route:
  receiver: owner
  group_by: [alertname]
  group_wait: 1m
  group_interval: 10m
  repeat_interval: 12h
  routes:
    # A page is sent again every 2 hours while it lasts; a ticket twice a day.
    - matchers: ['severity="page"']
      receiver: owner
      repeat_interval: 2h
receivers:
  - name: owner
    email_configs:
      - to: '${ALERT_EMAIL}'
        send_resolved: true
YAML
