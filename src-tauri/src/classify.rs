

use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Rule {
    pub id: i64,
    pub priority: i64,
    pub match_type: String,
    pub pattern: String,
    pub category_id: i64,
    #[serde(default)]
    pub domain: Option<String>,
    #[serde(default)]
    pub app_key: Option<String>,
}

enum Matcher {
    App(String),
    Domain(String),
    Page { domain: Option<String>, app_key: Option<String>, title: String },
    Title(Result<Regex, String>),
}

pub struct Classifier {
    rules: Vec<(Matcher, i64)>,
    cache: parking_lot::Mutex<HashMap<(String, Option<String>, String), Option<i64>>>,
}

fn specificity(rule: &Rule) -> i64 {
    if rule.match_type == "title" {
        if rule.domain.is_some() {
            return 5;
        }
        if rule.app_key.is_some() {
            return 4;
        }
    }
    match rule.match_type.as_str() {
        "domain" => 3,
        "title" => 2,
        _ => 1,
    }
}

pub fn domain_matches(domain: &str, pattern: &str) -> bool {
    domain == pattern || domain.strip_suffix(pattern).is_some_and(|rest| rest.ends_with('.'))
}

impl Classifier {
    pub fn new(mut rules: Vec<Rule>) -> Self {


        rules.sort_by(|a, b| {
            specificity(b)
                .cmp(&specificity(a))
                .then_with(|| {
                    if a.match_type == "domain" && b.match_type == "domain" {
                        b.pattern.len().cmp(&a.pattern.len())
                    } else {
                        std::cmp::Ordering::Equal
                    }
                })
                .then(b.priority.cmp(&a.priority))
                .then(b.id.cmp(&a.id))
        });
        let rules = rules
            .into_iter()
            .map(|r| {
                let m = match r.match_type.as_str() {
                    "domain" => Matcher::Domain(r.pattern.trim().to_lowercase()),
                    "title" if r.domain.is_some() || r.app_key.is_some() => Matcher::Page {
                        domain: r.domain.map(|domain| domain.trim().to_lowercase()),
                        app_key: r.app_key.map(|app_key| app_key.trim().to_lowercase()),
                        title: crate::model::normalize_title(&r.pattern),
                    },
                    "title" => Matcher::Title(
                        Regex::new(&format!("(?i){}", r.pattern)).map_err(|_| r.pattern.to_lowercase()),
                    ),
                    _ => Matcher::App(r.pattern.trim().to_lowercase()),
                };
                (m, r.category_id)
            })
            .collect();
        Self { rules, cache: Default::default() }
    }

    pub fn classify(&self, app: &str, domain: Option<&str>, title: &str) -> Option<i64> {
        let title = crate::model::normalize_title(title);
        let key = (app.to_string(), domain.map(str::to_string), title.clone());
        if let Some(hit) = self.cache.lock().get(&key) {
            return *hit;
        }
        let res = self.rules.iter().find_map(|(m, cat)| {
            let hit = match m {
                Matcher::App(p) => p == app,
                Matcher::Domain(p) => domain.is_some_and(|d| domain_matches(d, p)),
                Matcher::Page { domain: rule_domain, app_key: rule_app, title: rule_title } => {
                    rule_domain.as_deref().is_none_or(|p| domain.is_some_and(|d| domain_matches(d, p)))
                        && rule_app.as_deref().is_none_or(|p| app == p)
                        && title == rule_title.as_str()
                }
                Matcher::Title(Ok(re)) => re.is_match(&title),
                Matcher::Title(Err(sub)) => title.to_lowercase().contains(sub.as_str()),
            };
            hit.then_some(*cat)
        });
        let mut c = self.cache.lock();
        if c.len() > 50_000 {
            c.clear();
        }
        c.insert(key, res);
        res
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn r(id: i64, priority: i64, t: &str, p: &str, cat: i64) -> Rule {
        Rule { id, priority, match_type: t.into(), pattern: p.into(), category_id: cat, domain: None, app_key: None }
    }

    #[test]
    fn domain_beats_app_at_equal_priority() {
        let c = Classifier::new(vec![r(1, 0, "app", "firefox", 7), r(2, 0, "domain", "youtube.com", 5)]);
        assert_eq!(c.classify("firefox", Some("youtube.com"), ""), Some(5));
        assert_eq!(c.classify("firefox", Some("m.youtube.com"), ""), Some(5));
        assert_eq!(c.classify("firefox", Some("notyoutube.com"), ""), Some(7));
        assert_eq!(c.classify("firefox", None, ""), Some(7));
    }

    #[test]
    fn user_rule_beats_seed_of_same_type() {
        let c = Classifier::new(vec![r(1, 0, "domain", "youtube.com", 5), r(9, 100, "domain", "youtube.com", 3)]);
        assert_eq!(c.classify("firefox", Some("youtube.com"), ""), Some(3));
    }

    #[test]
    fn specific_subdomain_default_beats_parent_domain_default() {
        let c = Classifier::new(vec![r(1, 0, "domain", "docs.google.com", 5), r(2, 0, "domain", "google.com", 3)]);
        assert_eq!(c.classify("firefox", Some("docs.google.com"), ""), Some(5));
        assert_eq!(c.classify("firefox", Some("google.com"), ""), Some(3));
    }

    #[test]
    fn app_page_rule_overrides_app_default_without_leaking_to_other_apps() {
        let mut page = r(2, 100, "title", "Electrochemistry — Reader", 3);
        page.app_key = Some("reader".into());
        let c = Classifier::new(vec![r(1, 0, "app", "reader", 5), page]);
        assert_eq!(c.classify("reader", None, "Electrochemistry — Reader"), Some(3));
        assert_eq!(c.classify("reader", None, "Another document — Reader"), Some(5));
        assert_eq!(c.classify("other-app", None, "Electrochemistry — Reader"), None);
    }

    #[test]
    fn domain_page_rule_beats_app_scoped_page_rule() {
        let mut app_page = r(2, 100, "title", "Same title", 3);
        app_page.app_key = Some("firefox".into());
        let mut domain_page = r(3, 100, "title", "Same title", 5);
        domain_page.domain = Some("example.com".into());
        let c = Classifier::new(vec![app_page, domain_page]);
        assert_eq!(c.classify("firefox", Some("example.com"), "Same title"), Some(5));
    }

    #[test]
    fn recategorising_a_browser_keeps_site_rules() {
        let c = Classifier::new(vec![r(1, 0, "domain", "youtube.com", 5), r(9, 100, "app", "firefox", 7)]);
        assert_eq!(c.classify("firefox", Some("youtube.com"), ""), Some(5));
        assert_eq!(c.classify("firefox", Some("unknown.org"), ""), Some(7));
    }

    #[test]
    fn title_regex_and_fallback() {
        let c = Classifier::new(vec![r(1, 0, "title", r"\bjira\b", 1), r(2, 0, "title", "([bad", 2)]);
        assert_eq!(c.classify("x", None, "PROJ-1 - JIRA board"), Some(1));
        assert_eq!(c.classify("x", None, "has ([bad inside"), Some(2));
        assert_eq!(c.classify("x", None, "nothing"), None);
    }

    #[test]
    fn title_rules_match_unsaved_documents_like_saved_documents() {
        let c = Classifier::new(vec![r(1, 0, "title", r"^abc\.pdf — Charta$", 1)]);
        assert_eq!(c.classify("charta", None, "abc.pdf — Charta"), Some(1));
        assert_eq!(c.classify("charta", None, "abc.pdf * — Charta"), Some(1));
    }

    #[test]
    fn page_rule_overrides_site_default_and_is_domain_scoped() {
        let mut page = r(2, 100, "title", "A lesson — YouTube", 3);
        page.domain = Some("youtube.com".into());
        let c = Classifier::new(vec![r(1, 0, "domain", "youtube.com", 5), page]);
        assert_eq!(c.classify("firefox", Some("youtube.com"), "A lesson — YouTube"), Some(3));
        assert_eq!(c.classify("firefox", Some("m.youtube.com"), "A lesson — YouTube"), Some(3));
        assert_eq!(c.classify("firefox", Some("youtube.com"), "Another video — YouTube"), Some(5));
        assert_eq!(c.classify("firefox", Some("example.com"), "A lesson — YouTube"), None);
    }

    #[test]
    fn newest_wins_on_tie() {
        let c = Classifier::new(vec![r(1, 100, "app", "code", 1), r(2, 100, "app", "code", 3)]);
        assert_eq!(c.classify("code", None, ""), Some(3));
    }
}
