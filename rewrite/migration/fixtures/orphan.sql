CREATE TABLE public.parent (id text PRIMARY KEY);
CREATE TABLE public.child (id text PRIMARY KEY, parent_id text);
INSERT INTO public.child VALUES ('child-synthetic', 'missing-parent');
ALTER TABLE public.child ADD CONSTRAINT child_parent_fkey
    FOREIGN KEY (parent_id) REFERENCES public.parent(id) NOT VALID;
