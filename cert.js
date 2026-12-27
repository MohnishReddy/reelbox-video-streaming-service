const forge = require("node-forge");
const fs = require("fs");
const pki = forge.pki;
const ip = require("./network")().address;
fs.mkdirSync(".tls");
function issue(name, issuer) {
  const keys = pki.rsa.generateKeyPair(2048);
  const cert = pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01" + require("crypto").randomBytes(12).toString("hex");
  cert.validity.notBefore = new Date(Date.now() - 3600000);
  cert.validity.notAfter = new Date(
    Date.now() + 86400000 * (issuer ? 180 : 365),
  );
  cert.setSubject([{ name: "commonName", value: name }]);
  cert.setIssuer((issuer?.cert || cert).subject.attributes);
  cert.setExtensions(
    issuer
      ? [
          { name: "basicConstraints", cA: false },
          { name: "keyUsage", digitalSignature: true, keyEncipherment: true },
          { name: "extKeyUsage", serverAuth: true },
          { name: "subjectAltName", altNames: [{ type: 7, ip }] },
        ]
      : [
          {
            name: "basicConstraints",
            critical: true,
            cA: true,
            pathLenConstraint: 0,
          },
          {
            name: "keyUsage",
            critical: true,
            keyCertSign: true,
            cRLSign: true,
          },
        ],
  );
  cert.sign(issuer?.key || keys.privateKey, forge.md.sha256.create());
  return { cert, key: keys.privateKey };
}
const ca = issue("Reelbox Wi-Fi");
const server = issue(ip, ca);
fs.writeFileSync(".tls/reelbox.crt", pki.certificateToPem(ca.cert));
fs.writeFileSync(".tls/server.pem", pki.certificateToPem(server.cert));
fs.writeFileSync(".tls/key.pem", pki.privateKeyToPem(server.key), {
  mode: 0o600,
});
console.log(
  new (require("crypto").X509Certificate)(fs.readFileSync(".tls/reelbox.crt"))
    .fingerprint256,
);
