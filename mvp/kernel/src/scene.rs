//! 场景模型与指纹。
//!
//! 对应 PRD FR-20：执行前后各取场景指纹，只有后置差异校验一致才可宣告成功。
//! 指纹必须覆盖「可能影响复制结果」的属性（名称 + 位置 + 缩放），
//! 否则对象被移动后仍会算出相同指纹，限定恢复的前提条件就形同虚设。

use crate::json::{self, Json};
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq)]
pub struct Object {
    pub name: String,
    pub kind: String,
    pub loc: [f64; 3],
    pub scale: [f64; 3],
    pub selected: bool,
    /// 由本产品生成的复制体标记：限定恢复只删除这些对象
    pub created_by_op: Option<String>,
}

impl Object {
    pub fn to_json(&self) -> Json {
        let mut m = Json::obj();
        m.insert("name".into(), json::s(&self.name));
        m.insert("kind".into(), json::s(&self.kind));
        m.insert(
            "loc".into(),
            Json::Arr(self.loc.iter().map(|v| json::n(*v)).collect()),
        );
        m.insert(
            "scale".into(),
            Json::Arr(self.scale.iter().map(|v| json::n(*v)).collect()),
        );
        m.insert("selected".into(), json::b(self.selected));
        match &self.created_by_op {
            Some(op) => m.insert("created_by_op".into(), json::s(op)),
            None => m.insert("created_by_op".into(), Json::Null),
        };
        Json::Obj(m)
    }
}

#[derive(Debug, Clone, Default)]
pub struct Scene {
    pub objects: Vec<Object>,
}

impl Scene {
    /// 演示场景：一个已应用缩放的立方体，处于选中状态。
    pub fn demo() -> Self {
        Scene {
            objects: vec![Object {
                name: "Cube.001".into(),
                kind: "MESH".into(),
                loc: [0.0, 0.0, 0.0],
                scale: [1.0, 1.0, 1.0],
                selected: true,
                created_by_op: None,
            }],
        }
    }

    pub fn selected(&self) -> Vec<&Object> {
        self.objects.iter().filter(|o| o.selected).collect()
    }

    pub fn find(&self, name: &str) -> Option<&Object> {
        self.objects.iter().find(|o| o.name == name)
    }

    pub fn has(&self, name: &str) -> bool {
        self.find(name).is_some()
    }

    /// 稳定指纹：与对象在 Vec 中的顺序无关，但对名称、位置、缩放敏感。
    pub fn fingerprint(&self) -> String {
        let mut rows: Vec<String> = self
            .objects
            .iter()
            .map(|o| {
                format!(
                    "{}|{}|{:.6},{:.6},{:.6}|{:.6},{:.6},{:.6}",
                    o.name,
                    o.kind,
                    o.loc[0],
                    o.loc[1],
                    o.loc[2],
                    o.scale[0],
                    o.scale[1],
                    o.scale[2]
                )
            })
            .collect();
        rows.sort();
        let joined = rows.join(";");
        format!("{:016x}", fnv1a64(joined.as_bytes()))
    }

    pub fn summary(&self) -> Json {
        let mut m = Json::obj();
        m.insert("object_count".into(), json::n(self.objects.len() as f64));
        m.insert("selected_count".into(), json::n(self.selected().len() as f64));
        m.insert(
            "objects".into(),
            Json::Arr(self.objects.iter().map(|o| o.to_json()).collect()),
        );
        m.insert("fingerprint".into(), json::s(&self.fingerprint()));
        Json::Obj(m)
    }

    /// 场景差异：仅用于后置校验，不做任何写入。
    pub fn diff(before: &Scene, after: &Scene) -> SceneDiff {
        let names_before: Vec<&str> = before.objects.iter().map(|o| o.name.as_str()).collect();
        let names_after: Vec<&str> = after.objects.iter().map(|o| o.name.as_str()).collect();

        let added: Vec<String> = after
            .objects
            .iter()
            .filter(|o| !names_before.contains(&o.name.as_str()))
            .map(|o| o.name.clone())
            .collect();
        let removed: Vec<String> = before
            .objects
            .iter()
            .filter(|o| !names_after.contains(&o.name.as_str()))
            .map(|o| o.name.clone())
            .collect();
        let mut mutated: Vec<String> = Vec::new();
        for ob in &before.objects {
            if let Some(oa) = after.find(&ob.name) {
                if ob.loc != oa.loc || ob.scale != oa.scale {
                    mutated.push(ob.name.clone());
                }
            }
        }
        added.iter().for_each(|_| {});
        SceneDiff {
            added,
            removed,
            mutated,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct SceneDiff {
    pub added: Vec<String>,
    pub removed: Vec<String>,
    /// 原有对象被移动或缩放：这会让限定恢复的前提条件失效
    pub mutated: Vec<String>,
}

impl SceneDiff {
    pub fn to_json(&self) -> Json {
        let mut m = Json::obj();
        let f = |v: &Vec<String>| Json::Arr(v.iter().map(|s| json::s(s)).collect());
        m.insert("added".into(), f(&self.added));
        m.insert("removed".into(), f(&self.removed));
        m.insert("mutated".into(), f(&self.mutated));
        Json::Obj(m)
    }
}

/// FNV-1a 64：仅用于本地指纹比对，不作安全哈希用途。
///
/// 注意：质数必须是 0x100000001b3（1099511628211）。
/// 早期曾误写为 0x1000000001b3（多一个 0），它的低 32 位与正确值相同，
/// 因此单端自测全绿、只有与 Python 插件做跨端比对时才会暴露。
pub const FNV_PRIME: u64 = 0x100_0000_01b3;
pub const FNV_OFFSET: u64 = 0xcbf2_9ce4_8422_2325;

pub fn fnv1a64(data: &[u8]) -> u64 {
    let mut h: u64 = FNV_OFFSET;
    for b in data {
        h ^= *b as u64;
        h = h.wrapping_mul(FNV_PRIME);
    }
    h
}

pub fn op_token(seed: &str) -> String {
    format!("{:016x}", fnv1a64(seed.as_bytes()))
}

pub type Params = BTreeMap<String, Json>;
