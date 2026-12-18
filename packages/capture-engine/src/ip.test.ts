import { describe, expect, test } from "vitest";
import { classifyAddress, isAddressLiteral } from "./ip.js";

describe("classifyAddress", () => {
  test.each([
    ["8.8.8.8", "public"],
    ["93.184.215.14", "public"],
    ["127.0.0.1", "loopback"],
    ["127.12.0.9", "loopback"],
    ["10.1.2.3", "private"],
    ["172.16.0.1", "private"],
    ["172.31.255.255", "private"],
    ["172.32.0.1", "public"],
    ["192.168.1.10", "private"],
    ["169.254.169.254", "private"],
    ["100.64.0.1", "private"],
    ["0.0.0.0", "private"],
    ["224.0.0.1", "private"],
    ["255.255.255.255", "private"],
    ["198.18.0.1", "private"],
  ])("IPv4 %s is %s", (address, expected) => {
    expect(classifyAddress(address)).toBe(expected);
  });

  test.each([
    ["2606:4700::6810:84e5", "public"],
    ["[2606:4700::6810:84e5]", "public"],
    ["::1", "loopback"],
    ["[::1]", "loopback"],
    ["::", "private"],
    ["fd12:3456:789a::1", "private"],
    ["fe80::1%en0", "private"],
    ["ff02::1", "private"],
    ["2001:db8::1", "private"],
    ["::ffff:192.168.0.1", "private"],
    ["::ffff:8.8.8.8", "public"],
    ["::ffff:7f00:1", "loopback"],
    ["64:ff9b::10.0.0.1", "private"],
    ["64:ff9b::8.8.8.8", "public"],
  ])("IPv6 %s is %s", (address, expected) => {
    expect(classifyAddress(address)).toBe(expected);
  });

  test.each([
    "example.com",
    "1.2.3",
    "1.2.3.256",
    "01.2.3.4.5",
    "::ffff:1.2.3",
    "1:2:3:4:5:6:7:8:9",
    "1::2::3",
    "gggg::1",
  ])("%s is not an address", (value) => {
    expect(classifyAddress(value)).toBe("invalid");
    expect(isAddressLiteral(value)).toBe(false);
  });
});
