export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      course_drafts: {
        Row: {
          course_id: string;
          outline: Json | null;
          revision: number;
          working_title: string;
        };
        ComputedFields: never;
        Insert: {
          course_id: string;
          outline?: Json | null;
          revision?: number;
          working_title: string;
        };
        Update: {
          course_id?: string;
          outline?: Json | null;
          revision?: number;
          working_title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "course_drafts_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: true;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
        ];
      };
      course_versions: {
        Row: {
          course_id: string;
          draft_revision: number;
          id: string;
          number: number;
          outline: NonNullable<Json>;
          published_at: string;
          title: string;
        };
        ComputedFields: never;
        Insert: {
          course_id: string;
          draft_revision: number;
          id?: string;
          number: number;
          outline: NonNullable<Json>;
          published_at?: string;
          title: string;
        };
        Update: {
          course_id?: string;
          draft_revision?: number;
          id?: string;
          number?: number;
          outline?: NonNullable<Json>;
          published_at?: string;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "course_versions_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
        ];
      };
      courses: {
        Row: {
          id: string;
          published_version_id: string | null;
          slug: string;
          title: string;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          published_version_id?: string | null;
          slug: string;
          title: string;
        };
        Update: {
          id?: string;
          published_version_id?: string | null;
          slug?: string;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "courses_id_published_version_id_fkey";
            columns: ["id", "published_version_id"];
            isOneToOne: false;
            referencedRelation: "course_versions";
            referencedColumns: ["course_id", "id"];
          },
        ];
      };
      enrollments: {
        Row: {
          course_id: string;
          course_version_id: string | null;
          student_id: string;
        };
        ComputedFields: never;
        Insert: {
          course_id: string;
          course_version_id?: string | null;
          student_id: string;
        };
        Update: {
          course_id?: string;
          course_version_id?: string | null;
          student_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "enrollments_course_id_course_version_id_fkey";
            columns: ["course_id", "course_version_id"];
            isOneToOne: false;
            referencedRelation: "course_versions";
            referencedColumns: ["course_id", "id"];
          },
          {
            foreignKeyName: "enrollments_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "enrollments_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
        ];
      };
      instructor_assignments: {
        Row: {
          course_id: string;
          instructor_id: string;
        };
        ComputedFields: never;
        Insert: {
          course_id: string;
          instructor_id: string;
        };
        Update: {
          course_id?: string;
          instructor_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "instructor_assignments_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "instructor_assignments_instructor_id_fkey";
            columns: ["instructor_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
        ];
      };
      member_roles: {
        Row: {
          member_id: string;
          role: Database["public"]["Enums"]["train_e_role"];
        };
        ComputedFields: never;
        Insert: {
          member_id: string;
          role: Database["public"]["Enums"]["train_e_role"];
        };
        Update: {
          member_id?: string;
          role?: Database["public"]["Enums"]["train_e_role"];
        };
        Relationships: [
          {
            foreignKeyName: "member_roles_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
        ];
      };
      members: {
        Row: {
          email: string;
          id: string;
        };
        ComputedFields: never;
        Insert: {
          email: string;
          id: string;
        };
        Update: {
          email?: string;
          id?: string;
        };
        Relationships: [];
      };
      quiz_attempts: {
        Row: {
          activity_id: string;
          answers: NonNullable<Json>;
          course_id: string;
          course_version_id: string;
          grade: NonNullable<Json>;
          id: string;
          level_id: string;
          student_id: string;
          submitted_at: string;
        };
        ComputedFields: never;
        Insert: {
          activity_id: string;
          answers: NonNullable<Json>;
          course_id: string;
          course_version_id: string;
          grade: NonNullable<Json>;
          id: string;
          level_id: string;
          student_id: string;
          submitted_at?: string;
        };
        Update: {
          activity_id?: string;
          answers?: NonNullable<Json>;
          course_id?: string;
          course_version_id?: string;
          grade?: NonNullable<Json>;
          id?: string;
          level_id?: string;
          student_id?: string;
          submitted_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "quiz_attempts_course_id_course_version_id_fkey";
            columns: ["course_id", "course_version_id"];
            isOneToOne: false;
            referencedRelation: "course_versions";
            referencedColumns: ["course_id", "id"];
          },
          {
            foreignKeyName: "quiz_attempts_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
        ];
      };
      workbench_problems: {
        Row: { id: string; slug: string; definition: Json };
        Insert: { id?: string; slug: string; definition: Json };
        Update: { id?: string; slug?: string; definition?: Json };
        ComputedFields: never;
        Relationships: [];
      };
      xp_awards: {
        Row: {
          activity_id: string;
          activity_title: string;
          awarded_at: string;
          course_id: string;
          course_title: string;
          course_version_id: string;
          hint_xp_deduction: number;
          id: string;
          level_id: string;
          reward_key: string;
          source_id: string;
          source_kind: string;
          student_id: string;
          xp: number;
        };
        ComputedFields: never;
        Insert: {
          activity_id: string;
          activity_title: string;
          awarded_at?: string;
          course_id: string;
          course_title: string;
          course_version_id: string;
          hint_xp_deduction?: number;
          id?: string;
          level_id: string;
          reward_key: string;
          source_id: string;
          source_kind: string;
          student_id: string;
          xp: number;
        };
        Update: {
          activity_id?: string;
          activity_title?: string;
          awarded_at?: string;
          course_id?: string;
          course_title?: string;
          course_version_id?: string;
          hint_xp_deduction?: number;
          id?: string;
          level_id?: string;
          reward_key?: string;
          source_id?: string;
          source_kind?: string;
          student_id?: string;
          xp?: number;
        };
        Relationships: [
          {
            foreignKeyName: "xp_awards_course_id_course_version_id_fkey";
            columns: ["course_id", "course_version_id"];
            isOneToOne: false;
            referencedRelation: "course_versions";
            referencedColumns: ["course_id", "id"];
          },
          {
            foreignKeyName: "xp_awards_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      enroll_roster_member: { Args: { p_course: string; p_email: string }; Returns: undefined };
      record_roster_operation: {
        Args: { p_operation: string; p_course: string | null; p_success: number; p_failed: number }; Returns: undefined;
      };
      admin_operational_events: { Args: Record<PropertyKey, never>; Returns: Json };
      course_progress_report: { Args: { p_course: string; p_offset?: number }; Returns: Json };
      configure_instructor_tools: { Args: { p_digest: string | null }; Returns: undefined };
      instructor_draft_tool: {
        Args: { p_digest: string; p_operation: string; p_slug?: string; p_revision?: number; p_outline?: Json; p_tool?: string };
        Returns: Json;
      };
      assign_course_interviewer: { Args: { p_course: string; p_interviewer: string }; Returns: undefined };
      interview_queue: { Args: Record<PropertyKey, never>; Returns: Json };
      update_interview: {
        Args: { p_id: string; p_action: string; p_scheduled_at: string | null; p_meeting: string; p_feedback: string };
        Returns: Json;
      };
      reveal_evaluation_hint: { Args: { p_attempt: string; p_item: string; p_kind: string }; Returns: string };
      evaluation_history: { Args: { p_course: string; p_level: string; p_activity: string }; Returns: Json };
      start_evaluation: { Args: { p_course: string; p_level: string; p_activity: string; p_id: string }; Returns: Json };
      save_evaluation: {
        Args: { p_id: string; p_revision: number; p_answers: Json; p_code: Json; p_submit: boolean };
        Returns: Json;
      };
      run_evaluation_samples: { Args: { p_id: string; p_coding: string; p_source: string }; Returns: undefined };
      submit_due_evaluation: { Args: Record<PropertyKey, never>; Returns: boolean };
      submit_manual_assignment: {
        Args: { p_course: string; p_level: string; p_activity: string; p_id: string; p_evidence: string; p_repository: string };
        Returns: Json;
      };
      instructor_assignment_reviews: { Args: { p_course: string }; Returns: Json };
      review_manual_assignment: {
        Args: { p_course: string; p_id: string; p_status: string; p_feedback: string };
        Returns: undefined;
      };
      student_finish_lesson: {
        Args: { p_course: string; p_level: string; p_activity: string; p_mode: string };
        Returns: Json;
      };
      student_xp_history: {
        Args: { p_before?: string };
        Returns: Json;
      };
      claim_coding_job: { Args: Record<PropertyKey, never>; Returns: Json };
      finish_workbench_job: {
        Args: {
          p_id: string;
          p_lease: string;
          p_result: Json;
          p_sample_results: Json;
          p_verdict: string;
        };
        Returns: undefined;
      };
      edit_course_draft: {
        Args: {
          p_course: string;
          p_outline: Json;
          p_publish: boolean;
          p_revision: number;
          p_title: string;
        };
        Returns: Json;
      };
      student_catalog: {
        Args: Record<PropertyKey, never>;
        Returns: {
          slug: string;
          title: string;
          version: number;
        }[];
      };
      student_course: { Args: { p_course: string; p_level?: string }; Returns: Json };
      student_coding_runs: {
        Args: { p_course: string; p_level: string; p_activity: string };
        Returns: Json;
      };
      student_workbench_enqueue: {
        Args: {
          p_course: string;
          p_level: string;
          p_activity: string;
          p_code: string;
          p_mode: string;
          p_language_id: number;
        };
        Returns: Json;
      };
      student_enqueue_code: {
        Args: {
          p_course: string;
          p_level: string;
          p_activity: string;
          p_code: string;
          p_mode: string;
        };
        Returns: Json;
      };
      student_assessment_hint: {
        Args: { p_course: string; p_level: string; p_activity: string; p_question: string };
        Returns: string;
      };
      student_initial_assessment: {
        Args: { p_course: string; p_level: string; p_activity: string };
        Returns: Json;
      };
      student_grade_activity: {
        Args: {
          p_activity: string;
          p_answers: Json;
          p_attempt_id?: string;
          p_course: string;
          p_level: string;
        };
        Returns: Json;
      };
      student_quiz_attempts: {
        Args: { p_activity: string; p_before?: string; p_course: string; p_level: string };
        Returns: { id: string; submitted_at: string; grade: Json }[];
      };
    };
    Enums: {
      train_e_role: "admin" | "instructor" | "interviewer" | "student";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      train_e_role: ["admin", "instructor", "interviewer", "student"],
    },
  },
} as const;
