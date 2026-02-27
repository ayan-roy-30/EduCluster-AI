"""
Performance Prediction Model for EduCluster AI.

Given a student's current scores, attendance, study habits, etc., this model
predicts:
  1. Expected final performance score (0-100)
  2. Predicted improvement areas with actionable recommendations
  3. Risk level assessment

Uses a trained Random Forest Regressor (or Gradient Boosting) on the existing
student dataset.  When historical data is insufficient (< 10 students) it falls
back to a rule-based heuristic so there is always a prediction.
"""

import argparse
import json
import sys
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingRegressor, RandomForestClassifier
from sklearn.model_selection import cross_val_score
from sklearn.preprocessing import StandardScaler


# ──────────────────────────────────────────────────────────────────────
# Helpers
# ──────────────────────────────────────────────────────────────────────

def _to_number(v: Any) -> Optional[float]:
    if v is None:
        return None
    if isinstance(v, (int, float, np.number)) and np.isfinite(v):
        return float(v)
    s = str(v).strip()
    if not s:
        return None
    try:
        x = float(s)
        return x if np.isfinite(x) else None
    except Exception:
        return None


def _safe_col(df: pd.DataFrame, name: str) -> str:
    if name in df.columns:
        return name
    lowered = {str(c).strip().lower(): c for c in df.columns}
    key = name.strip().lower()
    if key in lowered:
        return lowered[key]
    return ""


def _norm_score(v: Optional[float]) -> Optional[float]:
    """Normalise a score to 0-100 range.  Scores <= 10 are treated as out-of-10."""
    if v is None:
        return None
    return v * 10.0 if v <= 10.0 else v


# ──────────────────────────────────────────────────────────────────────
# Rule-based fallback (always available)
# ──────────────────────────────────────────────────────────────────────

def _rule_based_prediction(student: Dict[str, Any]) -> Dict[str, Any]:
    """Simple heuristic when ML model is unavailable."""
    bengali = _norm_score(_to_number(student.get("bengali"))) or 50
    english = _norm_score(_to_number(student.get("english"))) or 50
    math    = _norm_score(_to_number(student.get("math"))) or 50
    science = _norm_score(_to_number(student.get("science"))) or 50
    attendance = _to_number(student.get("attendancePct")) or 70
    study_hours = _to_number(student.get("studyHoursPerWeek")) or 5
    assignment = _to_number(student.get("assignmentScore")) or 5

    avg_score = (bengali + english + math + science) / 4.0

    # Weighted prediction
    predicted = 0.50 * avg_score + 0.20 * attendance + 0.15 * (study_hours * 5) + 0.15 * (assignment * 10)
    predicted = max(0, min(100, predicted))

    # Improvement recommendations
    recommendations = []
    subjects = {"Bengali": bengali, "English": english, "Math": math, "Science": science}
    sorted_subj = sorted(subjects.items(), key=lambda x: x[1])

    for subj, score in sorted_subj:
        if score < 50:
            potential = min(score + 20, 80)
            recommendations.append({
                "area": subj,
                "currentScore": round(score, 1),
                "potentialScore": round(potential, 1),
                "improvement": round(potential - score, 1),
                "priority": "High",
                "tips": [
                    f"Focus 1-2 hours daily on {subj} fundamentals",
                    f"Practice previous year questions for {subj}",
                    f"Ask your teacher for extra {subj} worksheets",
                ],
            })
        elif score < 65:
            potential = min(score + 15, 85)
            recommendations.append({
                "area": subj,
                "currentScore": round(score, 1),
                "potentialScore": round(potential, 1),
                "improvement": round(potential - score, 1),
                "priority": "Medium",
                "tips": [
                    f"Revise key concepts in {subj} weekly",
                    f"Attempt challenging problems in {subj}",
                    f"Join study groups for {subj}",
                ],
            })
        elif score < 80:
            potential = min(score + 10, 95)
            recommendations.append({
                "area": subj,
                "currentScore": round(score, 1),
                "potentialScore": round(potential, 1),
                "improvement": round(potential - score, 1),
                "priority": "Low",
                "tips": [
                    f"Take on advanced {subj} problems",
                    f"Help peers in {subj} to reinforce your understanding",
                ],
            })

    if attendance < 75:
        recommendations.append({
            "area": "Attendance",
            "currentScore": round(attendance, 1),
            "potentialScore": min(attendance + 15, 95),
            "improvement": round(min(attendance + 15, 95) - attendance, 1),
            "priority": "High",
            "tips": [
                "Attend every class — even 5% more attendance can boost scores",
                "Set daily reminders for class timings",
            ],
        })

    if study_hours < 8:
        recommendations.append({
            "area": "Study Hours",
            "currentScore": round(study_hours, 1),
            "potentialScore": min(study_hours + 4, 15),
            "improvement": round(min(study_hours + 4, 15) - study_hours, 1),
            "priority": "Medium",
            "tips": [
                "Use Pomodoro technique — 25 min study, 5 min break",
                "Aim for 2-3 more focused hours per week",
            ],
        })

    # Risk
    if predicted >= 75:
        risk = "Low"
    elif predicted >= 55:
        risk = "Medium"
    else:
        risk = "High"

    return {
        "predictedScore": round(predicted, 1),
        "currentAvg": round(avg_score, 1),
        "potentialImprovement": round(max(0, predicted * 1.15 - avg_score), 1),
        "riskLevel": risk,
        "confidence": 0.65,
        "modelUsed": "rule-based",
        "recommendations": sorted(recommendations, key=lambda r: {"High": 0, "Medium": 1, "Low": 2}.get(r["priority"], 3)),
    }


# ──────────────────────────────────────────────────────────────────────
# ML-based prediction
# ──────────────────────────────────────────────────────────────────────

def _build_features(df: pd.DataFrame) -> pd.DataFrame:
    """Build feature matrix from student dataframe."""
    feats = pd.DataFrame()

    col_map = {
        "bengali": _safe_col(df, "bengali") or _safe_col(df, "Bengali"),
        "english": _safe_col(df, "english") or _safe_col(df, "English"),
        "math": _safe_col(df, "math") or _safe_col(df, "Math"),
        "science": _safe_col(df, "science") or _safe_col(df, "Science"),
        "attendance": _safe_col(df, "attendancePct") or _safe_col(df, "Attendance (%)") or _safe_col(df, "attendance"),
        "study_hours": _safe_col(df, "studyHoursPerWeek") or _safe_col(df, "Study Hours per Week"),
        "assignment": _safe_col(df, "assignmentScore") or _safe_col(df, "Assignment Score"),
        "participation": _safe_col(df, "classParticipation") or _safe_col(df, "class participation") or _safe_col(df, "classParticipationScore"),
    }

    for feat_name, col in col_map.items():
        if col and col in df.columns:
            feats[feat_name] = pd.to_numeric(df[col], errors="coerce").fillna(0)
        else:
            feats[feat_name] = 0

    # Normalise scores to 0-100
    for subj in ["bengali", "english", "math", "science"]:
        mask = feats[subj] <= 10
        feats.loc[mask, subj] = feats.loc[mask, subj] * 10

    # Derived features
    feats["avg_subject"] = feats[["bengali", "english", "math", "science"]].mean(axis=1)
    feats["min_subject"] = feats[["bengali", "english", "math", "science"]].min(axis=1)
    feats["max_subject"] = feats[["bengali", "english", "math", "science"]].max(axis=1)
    feats["subject_range"] = feats["max_subject"] - feats["min_subject"]
    feats["engagement"] = (feats["attendance"] / 10.0 + feats["participation"]) / 2.0
    feats["effort"] = (feats["study_hours"] + feats["assignment"]) / 2.0

    return feats


def ml_predict(all_students_df: pd.DataFrame, target_student: Dict[str, Any]) -> Dict[str, Any]:
    """
    Train a model on all_students and predict for the target student.
    Returns the same structure as rule-based but with ML confidence.
    """

    feats = _build_features(all_students_df)

    if len(feats) < 10:
        # Not enough data for ML — use rule-based
        return _rule_based_prediction(target_student)

    # Target: overall percentage
    y = feats["avg_subject"].values

    feature_cols = ["bengali", "english", "math", "science", "attendance",
                    "study_hours", "assignment", "participation",
                    "avg_subject", "min_subject", "max_subject", "subject_range",
                    "engagement", "effort"]

    X = feats[feature_cols].values

    # Train Gradient Boosting Regressor
    model = GradientBoostingRegressor(
        n_estimators=200,
        max_depth=4,
        learning_rate=0.1,
        random_state=42,
        subsample=0.8,
    )

    # Cross-validation score for confidence estimate
    try:
        cv_scores = cross_val_score(model, X, y, cv=min(5, len(feats)), scoring="r2")
        confidence = max(0.5, min(0.98, float(np.mean(cv_scores))))
    except Exception:
        confidence = 0.75

    model.fit(X, y)

    # Build target student features
    target_row = pd.DataFrame([target_student])
    target_feats = _build_features(target_row)
    X_target = target_feats[feature_cols].values

    predicted_score = float(model.predict(X_target)[0])
    predicted_score = max(0, min(100, predicted_score))

    # Feature importances for recommendations
    importances = dict(zip(feature_cols, model.feature_importances_))

    # Generate improvement simulations
    recommendations = []
    subjects = {
        "Bengali": float(target_feats["bengali"].iloc[0]),
        "English": float(target_feats["english"].iloc[0]),
        "Math": float(target_feats["math"].iloc[0]),
        "Science": float(target_feats["science"].iloc[0]),
    }

    for subj_name, current in sorted(subjects.items(), key=lambda x: x[1]):
        if current >= 90:
            continue

        # Simulate: what if this subject improved by 15%?
        simulated = target_feats.copy()
        subj_key = subj_name.lower()
        simulated[subj_key] = min(current + 15, 100)
        simulated["avg_subject"] = simulated[["bengali", "english", "math", "science"]].mean(axis=1)
        simulated["min_subject"] = simulated[["bengali", "english", "math", "science"]].min(axis=1)
        simulated["max_subject"] = simulated[["bengali", "english", "math", "science"]].max(axis=1)
        simulated["subject_range"] = simulated["max_subject"] - simulated["min_subject"]

        sim_pred = float(model.predict(simulated[feature_cols].values)[0])
        sim_pred = max(0, min(100, sim_pred))
        improvement = sim_pred - predicted_score

        if current < 50:
            priority = "High"
            tips = [
                f"Dedicate 1-2 hours daily to {subj_name} fundamentals",
                f"Practice 10 {subj_name} problems daily from textbook",
                f"Request extra help from your {subj_name} teacher",
                f"Watch concept videos on {subj_name} topics you find difficult",
            ]
        elif current < 65:
            priority = "Medium"
            tips = [
                f"Revise {subj_name} concepts weekly with practice tests",
                f"Focus on {subj_name} topics where you lost marks",
                f"Join a peer study group for {subj_name}",
            ]
        elif current < 80:
            priority = "Low"
            tips = [
                f"Challenge yourself with advanced {subj_name} problems",
                f"Aim for consistency in {subj_name} — avoid careless mistakes",
            ]
        else:
            priority = "Low"
            tips = [f"Maintain your strong {subj_name} performance"]

        recommendations.append({
            "area": subj_name,
            "currentScore": round(current, 1),
            "potentialScore": round(min(current + 15, 100), 1),
            "improvement": round(improvement, 1),
            "priority": priority,
            "tips": tips,
        })

    # Attendance & study hours recommendations
    att = float(target_feats["attendance"].iloc[0])
    if att < 75:
        recommendations.append({
            "area": "Attendance",
            "currentScore": round(att, 1),
            "potentialScore": round(min(att + 15, 95), 1),
            "improvement": round(min(att + 15, 95) - att, 1),
            "priority": "High",
            "tips": [
                "Every class counts — research shows 10% more attendance = 5-8% score boost",
                "Set daily alarms and prepare materials the night before",
            ],
        })

    sh = float(target_feats["study_hours"].iloc[0])
    if sh < 8:
        recommendations.append({
            "area": "Study Hours",
            "currentScore": round(sh, 1),
            "potentialScore": round(min(sh + 4, 15), 1),
            "improvement": round(min(sh + 4, 15) - sh, 1),
            "priority": "Medium",
            "tips": [
                "Use the Pomodoro technique (25 min focus / 5 min break)",
                "Create a fixed study schedule and stick to it",
                "Study in a quiet, distraction-free environment",
            ],
        })

    # Risk level
    if predicted_score >= 75:
        risk = "Low"
    elif predicted_score >= 55:
        risk = "Medium"
    else:
        risk = "High"

    current_avg = float(target_feats["avg_subject"].iloc[0])

    return {
        "predictedScore": round(predicted_score, 1),
        "currentAvg": round(current_avg, 1),
        "potentialImprovement": round(max(0, predicted_score * 1.15 - current_avg), 1),
        "riskLevel": risk,
        "confidence": round(confidence, 2),
        "modelUsed": "gradient-boosting",
        "recommendations": sorted(recommendations, key=lambda r: {"High": 0, "Medium": 1, "Low": 2}.get(r["priority"], 3)),
    }


# ──────────────────────────────────────────────────────────────────────
# CLI entry point
# ──────────────────────────────────────────────────────────────────────

def main() -> None:
    parser = argparse.ArgumentParser(description="Predict student performance")
    parser.add_argument("--dataset", required=True, help="Path to the CSV/XLSX with all students")
    parser.add_argument("--student", required=True, help="JSON string of the target student record")
    args = parser.parse_args()

    # Load dataset
    lower = args.dataset.lower()
    if lower.endswith(".csv"):
        df = pd.read_csv(args.dataset)
    elif lower.endswith(".xlsx") or lower.endswith(".xls"):
        df = pd.read_excel(args.dataset)
    else:
        print(json.dumps({"error": "Unsupported file type"}))
        sys.exit(1)

    student = json.loads(args.student)
    result = ml_predict(df, student)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
