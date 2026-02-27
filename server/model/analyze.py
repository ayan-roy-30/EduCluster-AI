import argparse
import json
from dataclasses import asdict, dataclass
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd
from sklearn.cluster import KMeans, DBSCAN, AgglomerativeClustering
from sklearn.impute import SimpleImputer
from sklearn.preprocessing import StandardScaler


@dataclass
class ClusterMeta:
    name: str
    color: str
    description: str


CLUSTERS: List[ClusterMeta] = [
    ClusterMeta(
        name="High Performers",
        color="#10b981",
        description="Consistently excellent performance across subjects",
    ),
    ClusterMeta(
        name="Steady Learners",
        color="#3b82f6",
        description="Good overall performance with room for improvement",
    ),
    ClusterMeta(
        name="Developing Skills",
        color="#f59e0b",
        description="Making progress, needs targeted support",
    ),
    ClusterMeta(
        name="Needs Support",
        color="#ef4444",
        description="Requires immediate intervention and additional resources",
    ),
]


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
        if np.isfinite(x):
            return x
    except Exception:
        return None
    return None


def _strip_columns(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    df.columns = [str(c).strip() for c in df.columns]
    return df


def _required_column(df: pd.DataFrame, name: str) -> str:
    # Exact match first, then a relaxed match.
    if name in df.columns:
        return name

    lowered = {str(c).strip().lower(): c for c in df.columns}
    key = name.strip().lower()
    if key in lowered:
        return lowered[key]

    raise KeyError(f"Missing required column: {name}")


def find_weakest_subject(row: pd.Series, subject_cols: List[str]) -> (str, float):
    subjects = {col: row[col] for col in subject_cols}
    weakest = min(subjects, key=lambda k: subjects[k])
    return weakest, float(subjects[weakest])


def generate_feedback(cluster_label: str, weakest_subject: str) -> str:
    if cluster_label == "High Performer":
        performance_msg = "Your performance is excellent. Keep maintaining this consistency."
    elif cluster_label == "Average Performer":
        performance_msg = "Your performance is moderate. There is scope for improvement."
    else:
        performance_msg = "Your performance indicates academic risk. Immediate improvement is required."

    subject_msg = f"Focus more on improving your {weakest_subject} performance."
    return performance_msg + "\n" + subject_msg


def assign_risk(cluster_label: str) -> str:
    if cluster_label == "High Performer":
        return "Low Risk"
    if cluster_label == "Average Performer":
        return "Medium Risk"
    return "High Risk"


def _map_to_dashboard_cluster(cluster_label: str) -> str:
    # Keep the existing dashboard vocabulary.
    if cluster_label == "High Performer":
        return "High Performers"
    if cluster_label == "Average Performer":
        return "Steady Learners"
    return "Needs Support"


def cluster_from_percent(percent: float) -> str:
    if percent >= 80:
        return "High Performers"
    if percent >= 65:
        return "Steady Learners"
    if percent >= 50:
        return "Developing Skills"
    return "Needs Support"


def analyze_dataframe(
    df: pd.DataFrame,
    algorithm: str = "kmeans",
    n_clusters: int = 3,
) -> Dict[str, Any]:
    """
    Analyze student data using the specified clustering algorithm.

    Parameters
    ----------
    df : DataFrame with student records.
    algorithm : "kmeans" (default), "dbscan", or "hierarchical".
    n_clusters : Number of clusters for KMeans / Hierarchical (ignored for DBSCAN).
    """
    df = _strip_columns(df)

    # Identify columns (your notebook column names).
    col_name = _required_column(df, "Name")
    col_id = _required_column(df, "Student ID")
    col_att = _required_column(df, "Attendance (%)")

    col_bengali = _required_column(df, "Bengali")
    col_english = _required_column(df, "English")
    col_math = _required_column(df, "Math")
    col_science = _required_column(df, "Science")

    col_assignment = _required_column(df, "Assignment Score")
    col_participation = _required_column(df, "class participation")
    col_study = _required_column(df, "Study Hours per Week")

    subject_cols = [col_bengali, col_english, col_math, col_science]

    # Keep identity columns separate.
    identity = df[[col_name, col_id]].copy()
    identity.columns = ["Name", "Student ID"]

    # Select numeric columns for preprocessing.
    df_clean = df.drop(columns=["Co-curricular Activity"], errors="ignore")

    # Coerce to numeric for expected numeric columns.
    numeric_cols = [
        col_att,
        col_bengali,
        col_english,
        col_math,
        col_science,
        col_assignment,
        col_participation,
        col_study,
    ]

    numeric = pd.DataFrame()
    for c in numeric_cols:
        numeric[c] = pd.to_numeric(df_clean[c], errors="coerce")

    # Impute missing numeric values.
    imputer = SimpleImputer(strategy="mean")
    imputed = pd.DataFrame(imputer.fit_transform(numeric), columns=numeric.columns)

    # Feature engineering (same as notebook logic).
    features = imputed.copy()
    features["Attendance_Scaled"] = features[col_att] / 10.0
    features["Academic_Score"] = (
        features[col_bengali] + features[col_english] + features[col_math] + features[col_science]
    ) / 4.0
    features["Engagement_Score"] = (features["Attendance_Scaled"] + features[col_participation]) / 2.0
    features["Effort_Score"] = (features[col_study] + features[col_assignment]) / 2.0
    features["Final_Performance_Score"] = (
        0.5 * features["Academic_Score"]
        + 0.3 * features["Engagement_Score"]
        + 0.2 * features["Effort_Score"]
    )

    clustering_features = features[["Academic_Score", "Engagement_Score", "Final_Performance_Score"]]

    # Choose clustering algorithm
    algorithm_lower = algorithm.lower()
    scaler = StandardScaler()
    scaled_features = scaler.fit_transform(clustering_features)

    if algorithm_lower == "dbscan":
        model = DBSCAN(eps=0.8, min_samples=3)
        cluster_ids = model.fit_predict(scaled_features)
        # DBSCAN labels -1 as noise; assign noise to lowest-performing cluster
        unique_labels = sorted(set(cluster_ids) - {-1})
        if len(unique_labels) == 0:
            cluster_ids = np.zeros(len(cluster_ids), dtype=int)
        else:
            noise_mask = cluster_ids == -1
            if noise_mask.any():
                # Assign noise points to the cluster with lowest mean performance
                means_by_cluster = {
                    lbl: features.loc[cluster_ids == lbl, "Final_Performance_Score"].mean()
                    for lbl in unique_labels
                }
                worst_cluster = min(means_by_cluster, key=means_by_cluster.get)
                cluster_ids[noise_mask] = worst_cluster
        n_actual_clusters = len(set(cluster_ids))
    elif algorithm_lower == "hierarchical":
        model = AgglomerativeClustering(n_clusters=n_clusters)
        cluster_ids = model.fit_predict(scaled_features)
        n_actual_clusters = n_clusters
    else:
        # Default: KMeans
        model = KMeans(n_clusters=n_clusters, random_state=42, n_init=10)
        cluster_ids = model.fit_predict(clustering_features)
        n_actual_clusters = n_clusters

    features["Cluster"] = cluster_ids

    # Interpret clusters by mean performance (dynamic label count)
    means = features.groupby("Cluster")["Final_Performance_Score"].mean().sort_values()
    ordered = list(means.index)

    # Dynamic cluster labeling based on actual cluster count
    if n_actual_clusters <= 2:
        label_pool = ["At-Risk Student", "High Performer"]
    elif n_actual_clusters == 3:
        label_pool = ["At-Risk Student", "Average Performer", "High Performer"]
    else:
        label_pool = ["At-Risk Student", "Below Average", "Average Performer", "Above Average", "High Performer"]

    # Map ordered clusters to labels (distribute evenly)
    cluster_labels = {}
    for i, cid in enumerate(ordered):
        idx = min(i, len(label_pool) - 1)
        # Distribute across available labels
        label_idx = int(i * len(label_pool) / len(ordered))
        label_idx = min(label_idx, len(label_pool) - 1)
        cluster_labels[cid] = label_pool[label_idx]

    features["Cluster_Label"] = features["Cluster"].map(cluster_labels)

    # Weakest subject + feedback.
    raw_subjects = df[subject_cols].apply(pd.to_numeric, errors="coerce").fillna(0)
    raw_subjects.columns = ["Bengali", "English", "Math", "Science"]

    weakest_subjects: List[str] = []
    lowest_marks: List[float] = []
    for i in range(len(raw_subjects)):
        row = raw_subjects.iloc[i]
        ws, lm = find_weakest_subject(row, list(raw_subjects.columns))
        weakest_subjects.append(ws)
        lowest_marks.append(lm)

    features["Weakest_Subject"] = weakest_subjects
    features["Lowest_Mark"] = lowest_marks
    features["AI_Tutor_Feedback"] = [
        generate_feedback(lbl, ws) for lbl, ws in zip(features["Cluster_Label"], features["Weakest_Subject"], strict=False)
    ]
    features["Risk_Level"] = [assign_risk(lbl) for lbl in features["Cluster_Label"]]

    # Dashboard-friendly aggregation.
    mapped_cluster = features["Cluster_Label"].map(_map_to_dashboard_cluster)

    cluster_counts: Dict[str, int] = {c.name: 0 for c in CLUSTERS}
    for name, cnt in mapped_cluster.value_counts().items():
        cluster_counts[str(name)] = int(cnt)

    def _avg_score_for(cluster_name: str) -> float:
        mask = mapped_cluster == cluster_name
        if not mask.any():
            return 0.0
        # Convert 1-10 scale to 0-100 for display.
        return float(np.round(features.loc[mask, "Final_Performance_Score"].mean() * 10.0, 2))

    clusters_payload = []
    for c in CLUSTERS:
        clusters_payload.append(
            {
                "name": c.name,
                "count": cluster_counts[c.name],
                "avgScore": _avg_score_for(c.name),
                "color": c.color,
                "description": c.description,
            }
        )

    # Scatter: Study hours vs predicted score (%).
    scatter = []
    for idx in range(len(features)):
        scatter.append(
            {
                "studyHours": float(features.loc[idx, col_study]),
                "score": float(np.round(features.loc[idx, "Final_Performance_Score"] * 10.0, 2)),
                "cluster": str(mapped_cluster.iloc[idx]),
                "name": str(identity.loc[idx, "Name"]) if pd.notna(identity.loc[idx, "Name"]) else str(identity.loc[idx, "Student ID"]),
            }
        )

    # Subject-wise distribution: classify each subject mark by the same cluster map derived per-student.
    subject_perf = []
    for subj in ["Bengali", "English", "Math", "Science"]:
        counts = {
            "High Performers": 0,
            "Steady Learners": 0,
            "Developing Skills": 0,
            "Needs Support": 0,
        }

        for idx in range(len(raw_subjects)):
            raw = float(raw_subjects.iloc[idx][subj])
            pct = raw * 10.0 if raw <= 10 else raw
            counts[cluster_from_percent(pct)] += 1

        subject_perf.append(
            {
                "subject": subj,
                "highPerf": counts["High Performers"],
                "steady": counts["Steady Learners"],
                "developing": counts["Developing Skills"],
                "needs": counts["Needs Support"],
            }
        )

    # At-risk students list.
    risk_mask = mapped_cluster == "Needs Support"
    at_risk_idx = features.loc[risk_mask, "Final_Performance_Score"].sort_values().index[:10]

    at_risk = []
    for idx in at_risk_idx:
        at_risk.append(
            {
                "name": str(identity.loc[idx, "Name"]) if pd.notna(identity.loc[idx, "Name"]) else "Unknown",
                "id": str(identity.loc[idx, "Student ID"]) if pd.notna(identity.loc[idx, "Student ID"]) else "Unknown",
                "avgScore": float(np.round(features.loc[idx, "Final_Performance_Score"] * 10.0, 2)),
                "subjects": [str(features.loc[idx, "Weakest_Subject"])],
                "lastActive": "Unknown",
            }
        )

    needs_support_count = int(cluster_counts["Needs Support"])
    low_attendance = int((imputed[col_att] < 60).sum())
    high_count = int(cluster_counts["High Performers"])

    insights = [
        {
            "type": "Alert",
            "message": (
                f"{needs_support_count} students are predicted as at-risk based on the trained model."
                if needs_support_count
                else "No students currently fall into the at-risk group."
            ),
            "action": "Review intervention plan",
            "priority": "High" if needs_support_count else "Low",
        },
        {
            "type": "Insight",
            "message": (
                f"{low_attendance} students have attendance below 60%, which may correlate with low performance."
                if low_attendance
                else "Attendance looks healthy overall (no students below 60%)."
            ),
            "action": "Monitor attendance trends",
            "priority": "Medium" if low_attendance else "Low",
        },
        {
            "type": "Opportunity",
            "message": (
                f"{high_count} students are predicted as high performers. Consider enrichment materials to sustain growth."
                if high_count
                else "No high performers identified yet — verify that marks are entered correctly."
            ),
            "action": "Share advanced resources",
            "priority": "Medium" if high_count else "Low",
        },
    ]

    return {
        "classInfo": {
            "className": "Class 10",
            "totalStudents": int(len(df)),
            "subject": "All Subjects",
            "term": "Current Term",
        },
        "algorithm": algorithm_lower,
        "nClusters": int(n_actual_clusters),
        "clusters": clusters_payload,
        "scatterData": scatter,
        "subjectPerformance": subject_perf,
        "atRiskStudents": at_risk,
        "aiInsights": insights,
        "generatedAt": pd.Timestamp.now("UTC").isoformat(),
    }


def read_file(path: str) -> pd.DataFrame:
    lower = path.lower()
    if lower.endswith(".csv"):
        return pd.read_csv(path)
    if lower.endswith(".xlsx") or lower.endswith(".xls"):
        return pd.read_excel(path)
    raise ValueError("Unsupported file type. Use .csv or .xlsx")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--algorithm", default="kmeans", choices=["kmeans", "dbscan", "hierarchical"])
    parser.add_argument("--n-clusters", type=int, default=3)
    args = parser.parse_args()

    df = read_file(args.input)
    result = analyze_dataframe(df, algorithm=args.algorithm, n_clusters=args.n_clusters)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
