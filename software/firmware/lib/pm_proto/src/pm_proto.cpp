#include "pm_proto.h"

#include <math.h>
#include <string.h>

namespace pm {

// --------------------------------------------------------- LineBuffer
LineBuffer::Result LineBuffer::push(char c) {
  if (c == '\r') return Result::None;
  if (c == '\n') {
    if (overflow_) {
      overflow_ = false;
      buf_.clear();
      return Result::Overflow;
    }
    if (buf_.empty()) return Result::None;
    line_.swap(buf_);
    buf_.clear();
    return Result::Line;
  }
  if (overflow_) return Result::None;
  if (buf_.size() >= lim::MAX_LINE_BYTES) {
    overflow_ = true;
    buf_.clear();
    return Result::None;
  }
  buf_.push_back(c);
  return Result::None;
}

// -------------------------------------------------------------- Proto
void Proto::on(const char* name, Handler h, bool idOptional) {
  table_.push_back(Entry{name, std::move(h), idOptional});
}

std::vector<std::string> Proto::commandNames() const {
  std::vector<std::string> out;
  for (const Entry& e : table_) out.push_back(e.name);
  return out;
}

void Proto::setId(JsonDocument& doc, const Cmd& c) {
  if (c.hasId) {
    doc["id"] = c.id;
  } else {
    doc["id"] = nullptr;
  }
}

bool Proto::emit(JsonDocument& doc, bool droppable) {
  char buf[1536];
  const size_t need = measureJson(doc);
  if (need >= sizeof(buf)) {
    dropped_++;
    return false;
  }
  if (droppable && sink_.space() < need + 2) {
    dropped_++;
    return false;
  }
  const size_t n = serializeJson(doc, buf, sizeof(buf));
  sink_.writeLine(buf, n);
  return true;
}

void Proto::ack(const Cmd& c) {
  JsonDocument doc;
  doc["ev"] = "ack";
  setId(doc, c);
  doc["ok"] = true;
  emit(doc);
}

void Proto::ack(const Cmd& c, JsonDocument& extra) {
  JsonDocument doc;
  doc["ev"] = "ack";
  setId(doc, c);
  doc["ok"] = true;
  for (JsonPairConst kv : extra.as<JsonObjectConst>()) {
    doc[kv.key()] = kv.value();
  }
  emit(doc);
}

void Proto::err(const Cmd& c, const char* code, const char* msg) {
  JsonDocument doc;
  doc["ev"] = "err";
  setId(doc, c);
  doc["code"] = code;
  doc["msg"] = msg;
  emit(doc);
}

void Proto::errNoCmd(const char* code, const char* msg) {
  Cmd none;
  err(none, code, msg);
}

void Proto::handleOverflow() {
  errNoCmd(err::TOO_LONG, "line longer than 512 bytes was dropped");
}

void Proto::handleLine(const std::string& line, uint32_t nowMs) {
  JsonDocument doc;
  DeserializationError e = deserializeJson(doc, line.c_str(), line.size());
  if (e != DeserializationError::Ok || !doc.is<JsonObject>()) {
    errNoCmd(err::BAD_JSON, "expected one JSON object per line");
    return;
  }
  // Any well-formed JSON object proves the host is alive.
  everHeard_ = true;
  lastHeardMs_ = nowMs;

  JsonObjectConst obj = doc.as<JsonObjectConst>();
  Cmd c;
  c.args = obj;

  // id: a whole number 0..4294967295, when present.
  JsonVariantConst idv = obj["id"];
  bool idBad = false;
  if (!idv.isNull()) {
    if (idv.is<uint32_t>() && !idv.is<bool>()) {
      c.id = idv.as<uint32_t>();
      c.hasId = true;
    } else {
      idBad = true;
    }
  }

  JsonVariantConst namev = obj["cmd"];
  if (!namev.is<const char*>()) {
    err(c, err::BAD_CMD, "missing \"cmd\" (a string)");
    return;
  }
  c.name = namev.as<const char*>();

  for (const Entry& entry : table_) {
    if (entry.name != c.name) continue;
    // hello and stop always run: a stop must never be refused over its id.
    if (idBad && !entry.idOptional) {
      err(c, err::BAD_ID, "\"id\" must be a whole number, 0 or above");
      return;
    }
    if (!c.hasId && !entry.idOptional) {
      err(c, err::BAD_ID, "this command needs an \"id\"");
      return;
    }
    entry.handler(c);
    return;
  }
  err(c, err::UNKNOWN_CMD, "unknown command");
}

}  // namespace pm
