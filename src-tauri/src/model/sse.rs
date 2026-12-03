#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SseEvent {
    Delta(String),
    Done,
    Error(String),
}

#[derive(Default)]
pub struct SseParser {
    buffer: Vec<u8>,
}

impl SseParser {
    pub fn push(&mut self, chunk: &[u8]) -> Vec<SseEvent> {
        self.buffer.extend_from_slice(chunk);
        let mut events = Vec::new();
        while let Some((frame_len, consumed)) = take_frame(&self.buffer) {
            let frame = self.buffer[..frame_len].to_vec();
            self.buffer.drain(..consumed);
            events.extend(parse_frame(&frame));
        }
        events
    }

    pub fn finish(&mut self) -> Vec<SseEvent> {
        if self.buffer.is_empty() {
            return Vec::new();
        }
        let frame = std::mem::take(&mut self.buffer);
        parse_frame(&frame)
    }
}

fn take_frame(buffer: &[u8]) -> Option<(usize, usize)> {
    let mut index = 0;
    while index + 1 < buffer.len() {
        if buffer[index] == b'\n' && buffer[index + 1] == b'\n' {
            return Some((index, index + 2));
        }
        if index + 3 < buffer.len()
            && buffer[index] == b'\r'
            && buffer[index + 1] == b'\n'
            && buffer[index + 2] == b'\r'
            && buffer[index + 3] == b'\n'
        {
            return Some((index, index + 4));
        }
        index += 1;
    }
    None
}

fn parse_frame(frame: &[u8]) -> Vec<SseEvent> {
    let Ok(text) = std::str::from_utf8(frame) else {
        return vec![SseEvent::Error("响应不是有效的 UTF-8".to_string())];
    };

    let mut events = Vec::new();
    for raw_line in text.split('\n') {
        let line = raw_line.trim_end_matches('\r').trim_start();
        if !line.starts_with("data:") {
            continue;
        }
        let data = line.trim_start_matches("data:").trim_start();
        if data.is_empty() {
            continue;
        }
        if data == "[DONE]" {
            events.push(SseEvent::Done);
            continue;
        }
        let value: serde_json::Value = match serde_json::from_str(data) {
            Ok(value) => value,
            Err(_) => {
                events.push(SseEvent::Error("响应格式无法解析".to_string()));
                continue;
            }
        };
        if let Some(error) = value.get("error") {
            let message = error
                .get("message")
                .and_then(|value| value.as_str())
                .unwrap_or("上游返回错误");
            events.push(SseEvent::Error(message.chars().take(200).collect()));
            continue;
        }
        let Some(choice) = value
            .get("choices")
            .and_then(|value| value.as_array())
            .and_then(|choices| choices.first())
        else {
            continue;
        };
        if let Some(content) = choice
            .get("delta")
            .and_then(|value| value.get("content"))
            .and_then(|value| value.as_str())
        {
            if !content.is_empty() {
                events.push(SseEvent::Delta(content.to_string()));
            }
        }
        if let Some(content) = choice
            .get("message")
            .and_then(|value| value.get("content"))
            .and_then(|value| value.as_str())
        {
            if !content.is_empty() {
                events.push(SseEvent::Delta(content.to_string()));
            }
        }
        if choice
            .get("finish_reason")
            .and_then(|value| value.as_str())
            .map(|reason| !reason.is_empty())
            .unwrap_or(false)
        {
            events.push(SseEvent::Done);
        }
    }
    events
}

#[cfg(test)]
mod tests {
    use super::*;

    fn delta_frame(content: &str) -> String {
        format!(
            "data: {{\"choices\":[{{\"delta\":{{\"content\":\"{content}\"}}}}]}}\n\n"
        )
    }

    #[test]
    fn parses_delta_and_done() {
        let mut parser = SseParser::default();
        let text = format!("{}data: [DONE]\n\n", delta_frame("你好"));
        let events = parser.push(text.as_bytes());
        assert_eq!(
            events,
            vec![SseEvent::Delta("你好".to_string()), SseEvent::Done]
        );
    }

    #[test]
    fn handles_crlf_and_split_utf8() {
        let mut parser = SseParser::default();
        let frame = "data: {\"choices\":[{\"delta\":{\"content\":\"你好\"}}]}\r\n\r\n";
        let bytes = frame.as_bytes();
        let split = bytes
            .windows(3)
            .position(|window| window == "你".as_bytes())
            .unwrap()
            + 1;
        assert!(parser.push(&bytes[..split]).is_empty());
        let events = parser.push(&bytes[split..]);
        assert_eq!(events, vec![SseEvent::Delta("你好".to_string())]);
    }

    #[test]
    fn ignores_comments_and_non_data_lines() {
        let mut parser = SseParser::default();
        let events = parser.push(b": keep-alive\nevent: message\n\n");
        assert!(events.is_empty());
    }

    #[test]
    fn reports_error_object() {
        let mut parser = SseParser::default();
        let events = parser.push(b"data: {\"error\":{\"message\":\"bad key\"}}\n\n");
        assert_eq!(events, vec![SseEvent::Error("bad key".to_string())]);
    }

    #[test]
    fn parses_full_message_json() {
        let mut parser = SseParser::default();
        let events = parser.push(
            b"data: {\"choices\":[{\"message\":{\"content\":\"hi\"},\"finish_reason\":\"stop\"}]}\n\n",
        );
        assert_eq!(
            events,
            vec![SseEvent::Delta("hi".to_string()), SseEvent::Done]
        );
    }

    #[test]
    fn finish_parses_remaining_frame() {
        let mut parser = SseParser::default();
        assert!(parser.push(b"data: {\"choices\":[{\"delta\":{\"content\":\"tail\"}}]}").is_empty());
        assert_eq!(
            parser.finish(),
            vec![SseEvent::Delta("tail".to_string())]
        );
    }

    #[test]
    fn malformed_data_returns_error_event() {
        let mut parser = SseParser::default();
        assert_eq!(
            parser.push(b"data: not-json\n\n"),
            vec![SseEvent::Error("响应格式无法解析".to_string())]
        );
    }
}
