// Palpation Mapper firmware: bench protocol (task 03a).
// NOT PROVEN ON HARDWARE. Protocol: docs/bench/protocol.md.
//
// The DevKitC-1 has two USB-C ports. This firmware listens and answers on
// both, so it does not matter which one the cable is in:
//   "UART" port -> CP2102N bridge -> UART0 (Serial0), 115200 baud
//   "USB"  port -> the chip's own USB-Serial/JTAG (HWCDCSerial)
#include <Arduino.h>
#include <HWCDC.h>
#include <Wire.h>

#include "esp32_hal.h"
#include "pm_bench.h"
#include "pm_config.h"
#include "pm_proto.h"

namespace {

class DualSink : public pm::LineSink {
 public:
  void writeLine(const char* line, size_t len) override {
    Serial0.write((const uint8_t*)line, len);
    Serial0.write('\n');
    // Bounded by setTxTimeoutMs(): never waits on a host that is not there.
    HWCDCSerial.write((const uint8_t*)line, len);
    HWCDCSerial.write('\n');
  }
  size_t space() override {
    const int n = Serial0.availableForWrite();
    return n > 0 ? (size_t)n : 0;
  }
};

pm::Config g_cfg;
pm::NvsStore g_store;
pm::Esp32Hal g_hal(g_cfg);
DualSink g_sink;
pm::Proto g_proto(g_sink);
pm::Bench g_bench(g_hal, g_proto, g_cfg, g_store);
pm::LineBuffer g_uartLine;
pm::LineBuffer g_usbLine;

// Read what has arrived, at most 256 bytes per pass so one chatty port can
// never starve the safety checks in tick().
void pump(Stream& in, pm::LineBuffer& lb) {
  for (int n = 0; n < 256 && in.available() > 0; n++) {
    const int c = in.read();
    if (c < 0) break;
    switch (lb.push((char)c)) {
      case pm::LineBuffer::Result::Line:
        g_proto.handleLine(lb.line(), g_hal.nowMs());
        break;
      case pm::LineBuffer::Result::Overflow:
        g_proto.handleOverflow();
        break;
      default:
        break;
    }
  }
}

}  // namespace

void setup() {
  // Order matters. The stored config holds the EN polarity, so it is read
  // first; then the HAL puts every output in its safe state; only then do
  // the serial ports open.
  g_cfg = pm::Bench::loadConfig(g_store);
  g_hal.begin();

  Serial0.setTxBufferSize(4096);
  Serial0.begin(115200);
  HWCDCSerial.setTxBufferSize(4096);
  HWCDCSerial.setTxTimeoutMs(2);
  HWCDCSerial.begin(115200);

  g_bench.begin();
}

void loop() {
  pump(Serial0, g_uartLine);
  pump(HWCDCSerial, g_usbLine);
  g_bench.tick();
  delay(1);
}
