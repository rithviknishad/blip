// Adapted from ohcnetwork/care_fe (src/components/ui/form.tsx), MIT License,
// Copyright (c) 2024 Open Healthcare Network.
import { cn } from "@/lib/utils";
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import {
  Children,
  createContext,
  useContext,
  useId,
  type ComponentProps,
  type HTMLAttributes,
  type ReactElement,
  type Ref,
} from "react";
import {
  Controller,
  FormProvider,
  useFormContext,
  useFormState,
  type ControllerProps,
  type FieldPath,
  type FieldValues,
} from "react-hook-form";
import { useTranslation } from "react-i18next";

export const Form = FormProvider;

const FormFieldContext = createContext<{ name: string } | null>(null);
const FormItemContext = createContext<{ id: string } | null>(null);

export function FormField<
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues>,
  TTransformedValues,
>(props: ControllerProps<TFieldValues, TName, TTransformedValues>) {
  return (
    <FormFieldContext.Provider value={{ name: props.name }}>
      <Controller {...props} />
    </FormFieldContext.Provider>
  );
}

function useFormField() {
  const field = useContext(FormFieldContext);
  const item = useContext(FormItemContext);
  const { getFieldState } = useFormContext();
  const formState = useFormState({ name: field?.name });
  if (!field || !item)
    throw new Error("Use form parts inside <FormField> and <FormItem>");
  return {
    controlId: `${item.id}-control`,
    labelId: `${item.id}-label`,
    descriptionId: `${item.id}-description`,
    messageId: `${item.id}-message`,
    ...getFieldState(field.name, formState),
  };
}

export function FormItem({ className, ...props }: ComponentProps<"div">) {
  const id = useId();
  return (
    <FormItemContext.Provider value={{ id }}>
      <div
        data-slot="form-item"
        className={cn("grid content-start gap-[7px]", className)}
        {...props}
      />
    </FormItemContext.Provider>
  );
}

const labelClasses = "text-ink-soft text-sm font-semibold";

export function FormLabel({ className, ...props }: ComponentProps<"label">) {
  const { controlId, labelId } = useFormField();
  return (
    <label
      id={labelId}
      htmlFor={controlId}
      className={cn(labelClasses, className)}
      {...props}
    />
  );
}

/** Names a group of controls, where a `<label>` cannot point at just one. */
export function FormGroupLabel({ className, ...props }: ComponentProps<"p">) {
  const { labelId } = useFormField();
  return <p id={labelId} className={cn(labelClasses, className)} {...props} />;
}

/** Links its one child to the label, the description and the error. */
export function FormControl({
  children,
  group = false,
  ref,
  ...props
}: HTMLAttributes<HTMLElement> & {
  /** The child is a group of controls, named by `FormGroupLabel`. */
  group?: boolean;
  ref?: Ref<HTMLElement>;
}) {
  const { error, controlId, labelId, descriptionId, messageId } =
    useFormField();
  return useRender({
    render: Children.only(children) as ReactElement,
    ref,
    props: mergeProps(
      {
        id: controlId,
        "aria-labelledby": group ? labelId : undefined,
        "aria-describedby": error ? messageId : descriptionId,
        "aria-invalid": error ? true : undefined,
      },
      props,
    ),
  });
}

export function FormDescription({ className, ...props }: ComponentProps<"p">) {
  const { error, descriptionId } = useFormField();
  // The error replaces the hint, so the form does not jump twice.
  if (error) return null;
  return (
    <p
      id={descriptionId}
      className={cn("text-sm text-ink-faint", className)}
      {...props}
    />
  );
}

/** The problem with the field. Messages from our schemas are translation keys. */
export function FormMessage({ className, ...props }: ComponentProps<"p">) {
  const { t } = useTranslation();
  const { error, messageId } = useFormField();
  const message = error?.message ?? error?.root?.message;
  if (!message) return null;
  return (
    <p
      id={messageId}
      className={cn("text-sm text-danger", className)}
      {...props}
    >
      {t(message as never)}
    </p>
  );
}
