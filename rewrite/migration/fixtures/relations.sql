CREATE TABLE public.parent (id text PRIMARY KEY);
CREATE TABLE public.child (id text PRIMARY KEY, parent_id text REFERENCES public.parent(id));
CREATE TABLE public.pivot (
    parent_id text REFERENCES public.parent(id),
    child_id text REFERENCES public.child(id),
    PRIMARY KEY (parent_id, child_id)
);
INSERT INTO public.parent VALUES ('legacy-a'), ('legacy-b');
INSERT INTO public.child VALUES ('child-a','legacy-a'), ('child-b',NULL);
INSERT INTO public.pivot VALUES ('legacy-a','child-a');
