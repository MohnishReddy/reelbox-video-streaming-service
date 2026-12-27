const net = require("net");
const os = require("os");

function lan() {
  const address = process.env.LAN_IP;
  if (address === "127.0.0.1")
    return { address, allows: (ip) => ip === address };
  const privateRanges = new net.BlockList();
  privateRanges.addSubnet("10.0.0.0", 8);
  privateRanges.addSubnet("172.16.0.0", 12);
  privateRanges.addSubnet("192.168.0.0", 16);
  const interfaces = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => net.isIPv4(i.address) && privateRanges.check(i.address));
  const selected = interfaces.find((i) => i.address === address);
  if (!selected || !selected.cidr)
    throw Error(
      "Set LAN_IP to a private IPv4 address on this computer. Available: " +
        interfaces.map((i) => i.address).join(", "),
    );
  const subnet = new net.BlockList();
  subnet.addSubnet(address, Number(selected.cidr.split("/")[1]));
  return {
    address,
    allows: (ip) => privateRanges.check(ip) && subnet.check(ip),
  };
}
module.exports = lan;
