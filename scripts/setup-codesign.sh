#!/usr/bin/env bash
set -euo pipefail

CERT_NAME="${VERSO_SIGN_IDENTITY:-Verso Local Signing}"
KEYCHAIN="${HOME}/Library/Keychains/login.keychain-db"

if security find-identity -v -p codesigning "${KEYCHAIN}" 2>/dev/null | grep -Fq "\"${CERT_NAME}\""; then
    echo "Local code-signing identity '${CERT_NAME}' is already installed and valid."
    exit 0
fi

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/verso-codesign.XXXXXX")"
trap 'rm -rf "${WORK_DIR}"' EXIT

CONF_FILE="${WORK_DIR}/cert.cnf"
KEY_FILE="${WORK_DIR}/key.pem"
CERT_FILE="${WORK_DIR}/cert.pem"
P12_FILE="${WORK_DIR}/identity.p12"
P12_PASS="$(openssl rand -hex 16)"

cat > "${CONF_FILE}" <<EOF
[ req ]
default_bits       = 2048
distinguished_name = req_dn
x509_extensions    = v3_codesign
prompt             = no

[ req_dn ]
CN = ${CERT_NAME}

[ v3_codesign ]
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
basicConstraints = critical, CA:false
subjectKeyIdentifier = hash
EOF

echo "Generating local self-signed Code Signing certificate '${CERT_NAME}'..."
openssl req -x509 -newkey rsa:2048 -nodes \
    -keyout "${KEY_FILE}" \
    -out "${CERT_FILE}" \
    -days 3650 \
    -config "${CONF_FILE}" >/dev/null 2>&1

openssl pkcs12 -export \
    -inkey "${KEY_FILE}" \
    -in "${CERT_FILE}" \
    -out "${P12_FILE}" \
    -passout "pass:${P12_PASS}" >/dev/null 2>&1

echo "Importing identity into ${KEYCHAIN}..."
security import "${P12_FILE}" \
    -k "${KEYCHAIN}" \
    -P "${P12_PASS}" \
    -T /usr/bin/codesign >/dev/null

echo "Trusting certificate for code signing (macOS may prompt once for your login password)..."
if security add-trusted-cert -r trustRoot -p codeSign -k "${KEYCHAIN}" "${CERT_FILE}"; then
    echo "Local code-signing identity '${CERT_NAME}' is ready. Future 'make install' builds will keep a stable macOS TCC identity."
else
    echo "Certificate imported into login keychain. Open Keychain Access -> '${CERT_NAME}' -> Trust -> Code Signing: Always Trust."
    exit 1
fi
